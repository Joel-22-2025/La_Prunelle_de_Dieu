// ===========================================================================
// Service Factures — collection Firestore "factures" + export PDF.
// ---------------------------------------------------------------------------
// RG-08 : toute vente validée est associée à une facture.
// RG-09 : chaque facture possède un numéro unique.
//   → Numérotation GLOBALE continue sur 7 chiffres (compteurs/global).
//   → NE PAS réinitialiser le compteur annuellement.
//
// Export PDF : ticket 80 mm sans logo (exporterTicketPDF) ou A4 jsPDF +
// jspdf-autotable. En-tête : src/config/pharmacieConfig.js.
// Le rendu PDF doit être IDENTIQUE à la prévisualisation écran.
// ===========================================================================
import { collection, doc, getDoc, getDocs, limit, orderBy, query } from 'firebase/firestore'
import { db } from '../firebase/config'
import { PHARMACIE_CONFIG, TICKET_INFO } from '@/config/pharmacieConfig'
import {
  formatMontant,
  formatNombre,
  formatDate,
  formatNumeroFacture,
  libelleModePaiement,
  libelleRole,
} from '@/utils/formatage'

// ---------------------------------------------------------------------------
// Compatibilité : anciennes définitions centralisées vers la config officielle
// (le dashboard et venteService les importent encore via factureService).
// ---------------------------------------------------------------------------
export const PHARMACIE_INFO = PHARMACIE_CONFIG

export function pharmacieInfo() {
  return { ...PHARMACIE_CONFIG }
}

// ---------------------------------------------------------------------------
// Helpers internes.
// ---------------------------------------------------------------------------
const toArray = (snapshot) => snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }))

// ---------------------------------------------------------------------------
// Lecture.
// ---------------------------------------------------------------------------
export async function getFactureById(id) {
  const snapshot = await getDoc(doc(db, 'factures', id))
  return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null
}

export async function getFactureByVenteId(venteId) {
  const snapshot = await getDocs(query(collection(db, 'factures'), limit(500)))
  const factures = toArray(snapshot)
  return factures.find((f) => f.venteId === venteId) || null
}

// Liste des factures (les plus récentes en premier).
export async function getFactures({ limitMax = 500 } = {}) {
  const q = query(collection(db, 'factures'), orderBy('date', 'desc'), limit(limitMax))
  return toArray(await getDocs(q))
}

// ---------------------------------------------------------------------------
// Prochain numéro de facture (lecture seule du compteur).
// Numérotation GLOBALE continue (compteurs/global), jamais réinitialisée.
// La numérotation définitive se fait DANS la transaction de vente (unicité
// garantie), cette fonction ne sert qu'à l'affichage.
// ---------------------------------------------------------------------------
export async function genererNumeroFacture() {
  const snapshot = await getDoc(doc(db, 'compteurs', 'global'))
  const dernier = snapshot.exists() ? Number(snapshot.data().dernierNumeroFacture ?? 0) : 0
  return String(dernier + 1).padStart(7, '0')
}

// ---------------------------------------------------------------------------
// Chargement du logo vers base64 (jsPDF ne charge pas les images par URL).
// ---------------------------------------------------------------------------
async function chargerLogoBase64() {
  try {
    const res = await fetch(PHARMACIE_CONFIG.logo)
    if (!res.ok) throw new Error('Logo introuvable')
    const blob = await res.blob()
    return await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Export PDF du ticket thermique 80 mm (largeur utile 72 mm).
// Même modèle que l'aperçu écran (FacturePreview en mode ticket) : en-tête
// centré sans logo, une seule date (vente), pas de « Client de passage » ni
// de rôle, pas de ligne de paiement séparée, « Merci ! » à droite du vendeur.
// La hauteur de page est calculée au plus juste (retours à la ligne des
// articles mesurés) : le PDF s'arrête après la dernière ligne, sans blanc.
// ---------------------------------------------------------------------------
function exporterTicketPDF(facture, jsPDF) {
  const c = TICKET_INFO
  const lignes = facture.lignes || []
  const isEspeces = facture.modePaiement === 'especes'
  const montantRecu = facture.montantRecu ?? null
  const reliquat = facture.rendu ?? null
  const nomClient = facture.client?.nom?.trim()
  const clientNom = nomClient && nomClient !== 'Client de passage' ? nomClient : null
  const paiementGauche = isEspeces
    ? montantRecu !== null
      ? `Espèces : ${formatNombre(montantRecu)}`
      : libelleModePaiement(facture.modePaiement)
    : libelleModePaiement(facture.modePaiement)
  const paiementDroite = isEspeces && reliquat !== null ? `Rendu : ${formatNombre(reliquat)}` : ''
  const afficherPaiement =
    (isEspeces && (montantRecu !== null || reliquat !== null)) ||
    (!isEspeces && Boolean(facture.modePaiement))

  const pageWidth = 80
  const marginX = 4 // 80 - 2 × 4 = 72 mm utiles
  const contentWidth = pageWidth - 2 * marginX
  const centreX = pageWidth / 2
  const mmParPt = 25.4 / 72
  const tailleTitre = 10
  const taillePetit = 6.75
  const tailleCorps = 8.25
  const tailleTotal = 11.25
  const interligne = (taille) => taille * mmParPt * 1.25
  const separateurHauteur = 2.3 // marge 1 mm + trait + marge 1 mm

  const entete = [
    { texte: c.nom, taille: tailleTitre, gras: true },
    { texte: c.sousTitre, taille: tailleCorps },
    { texte: c.adresse, taille: tailleCorps },
    { texte: `Tél : ${c.telephone1} / ${c.telephone2}`, taille: tailleCorps },
    { texte: `IFU : ${c.ifu}`, taille: taillePetit },
    { texte: `Aut. N° ${c.autorisation}`, taille: taillePetit },
  ]

  // Mesure des retours à la ligne (doc temporaire) pour caler la hauteur.
  const mesure = new jsPDF({ unit: 'mm', format: [pageWidth, 297] })
  mesure.setFont('helvetica', 'normal')
  mesure.setFontSize(tailleCorps)
  const articles = lignes.map((l) => {
    const droite = formatNombre(l.sousTotal)
    const largeurGauche = Math.max(10, contentWidth - mesure.getTextWidth(droite) - 2)
    return {
      droite,
      gaucheLignes: mesure.splitTextToSize(`${l.quantite ?? 1} x ${l.designation || '—'}`, largeurGauche),
    }
  })

  let hauteur = 2 // padding haut
  for (const ligneEntete of entete) {
    mesure.setFont('helvetica', ligneEntete.gras ? 'bold' : 'normal')
    mesure.setFontSize(ligneEntete.taille)
    hauteur += mesure.splitTextToSize(ligneEntete.texte, contentWidth).length * interligne(ligneEntete.taille)
  }
  hauteur += separateurHauteur // après l'en-tête
  hauteur += interligne(tailleCorps) // Ticket N° + date
  if (clientNom) hauteur += interligne(tailleCorps)
  hauteur += separateurHauteur
  for (const article of articles) hauteur += article.gaucheLignes.length * interligne(tailleCorps)
  hauteur += separateurHauteur
  hauteur += interligne(tailleTotal) // TOTAL
  if (afficherPaiement) hauteur += interligne(tailleCorps)
  hauteur += interligne(tailleCorps) // Vendeur / Merci !
  if (facture.statut === 'annulee') hauteur += interligne(tailleCorps)
  hauteur += 2 // padding bas : aucune ligne supplémentaire

  // jsPDF intervertit largeur/hauteur quand le format choisi contredit
  // l'orientation (page plus large que haute en portrait) : on choisit
  // l'orientation qui préserve [80, hauteur] dans les deux cas.
  const doc = new jsPDF({
    unit: 'mm',
    format: [pageWidth, hauteur],
    orientation: hauteur <= pageWidth ? 'landscape' : 'portrait',
  })
  let y = 2

  const centrer = (texte, taille, gras = false) => {
    doc.setFont('helvetica', gras ? 'bold' : 'normal')
    doc.setFontSize(taille)
    for (const ligneTexte of doc.splitTextToSize(texte, contentWidth)) {
      doc.text(ligneTexte, centreX, y + taille * mmParPt, { align: 'center' })
      y += interligne(taille)
    }
  }
  const separateur = () => {
    doc.setLineWidth(0.2)
    doc.setLineDashPattern([1, 1], 0)
    doc.line(marginX, y + 1, pageWidth - marginX, y + 1)
    doc.setLineDashPattern([], 0)
    y += separateurHauteur
  }
  const ligneFlex = (gauche, droite, taille, gras = false) => {
    doc.setFont('helvetica', gras ? 'bold' : 'normal')
    doc.setFontSize(taille)
    const largeurGauche = droite ? Math.max(10, contentWidth - doc.getTextWidth(droite) - 2) : contentWidth
    doc.splitTextToSize(gauche, largeurGauche).forEach((partie, i) => {
      doc.text(partie, marginX, y + taille * mmParPt)
      if (i === 0 && droite) doc.text(droite, pageWidth - marginX, y + taille * mmParPt, { align: 'right' })
      y += interligne(taille)
    })
  }

  for (const ligneEntete of entete) centrer(ligneEntete.texte, ligneEntete.taille, ligneEntete.gras)
  separateur()
  ligneFlex(`Ticket N° ${formatNumeroFacture(facture.numero)}`, formatDate(facture.date), tailleCorps)
  if (clientNom) ligneFlex(`Client : ${clientNom}`, '', tailleCorps)
  separateur()

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(tailleCorps)
  for (const article of articles) {
    article.gaucheLignes.forEach((partie, i) => {
      doc.text(partie, marginX, y + tailleCorps * mmParPt)
      if (i === 0) doc.text(article.droite, pageWidth - marginX, y + tailleCorps * mmParPt, { align: 'right' })
      y += interligne(tailleCorps)
    })
  }

  separateur()
  ligneFlex('TOTAL', formatMontant(facture.montantTotal), tailleTotal, true)
  if (afficherPaiement) ligneFlex(paiementGauche, paiementDroite, tailleCorps)
  ligneFlex(`Vendeur : ${facture.pharmacienNom || '—'}`, 'Merci !', tailleCorps)

  if (facture.statut === 'annulee') {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(tailleCorps)
    doc.setTextColor(220, 38, 38)
    doc.text('FACTURE ANNULÉE', centreX, y + tailleCorps * mmParPt, { align: 'center' })
    doc.setTextColor(0)
    y += interligne(tailleCorps)
  }

  const nomFichier = `${(formatNumeroFacture(facture.numero) || 'facture').replace(/[^\w-]+/g, '_')}.pdf`
  doc.save(nomFichier)
}

// ---------------------------------------------------------------------------
// Export PDF (jsPDF + autotable). formatPDF : "ticket" (80mm) | "a4".
// ---------------------------------------------------------------------------
export async function exporterFacturePDF(facture, { formatPDF = 'ticket' } = {}) {
  if (!facture) throw new Error('Facture introuvable.')

  const { jsPDF } = await import('jspdf')

  // Ticket 80 mm : modèle dédié sans logo (voir exporterTicketPDF).
  if (formatPDF === 'ticket') {
    exporterTicketPDF(facture, jsPDF)
    return
  }

  const autoTable = (await import('jspdf-autotable')).default

  const c = PHARMACIE_CONFIG
  const lignes = facture.lignes || []
  const client = facture.client
  const isTicket = formatPDF === 'ticket'
  const isEspeces = facture.modePaiement === 'especes'
  const montantRecu = facture.montantRecu ?? null
  const reliquat = facture.rendu ?? null
  const role = facture.pharmacienRole ? ` (${libelleRole(facture.pharmacienRole)})` : ''

  // -------------------------------------------------------------------------
  // Dimensions.
  // -------------------------------------------------------------------------
  const pageWidth = isTicket ? 80 : 210
  const marginX = isTicket ? 5 : 20
  const contentWidth = pageWidth - 2 * marginX

  const hauteurEstimee = (isTicket ? 95 : 120) + lignes.length * 8
  const doc = new jsPDF({ unit: 'mm', format: isTicket ? [pageWidth, hauteurEstimee] : 'a4' })

  const logoBase64 = await chargerLogoBase64()
  let y = 8

  // -------------------------------------------------------------------------
  // En-tête officiel : logo à gauche + coordonnées exactes.
  // -------------------------------------------------------------------------
  const logoSize = isTicket ? 15 : 22
  if (logoBase64) {
    doc.addImage(logoBase64, 'PNG', marginX, y, logoSize, logoSize)
  }
  const texteX = marginX + logoSize + 4

  const nomLines = doc.splitTextToSize(c.nom, pageWidth - texteX - marginX)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(isTicket ? 9 : 13)
  doc.text(nomLines, texteX, y + (isTicket ? 2 : 3))

  let yy = y + (isTicket ? 2 : 3) + nomLines.length * (isTicket ? 3.4 : 6)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(isTicket ? 7 : 10)

  const autorisation1 = `Autorisation N° : ${c.autorisation1}`
  doc.text(autorisation1, texteX, yy)
  const prefixW = doc.getTextWidth(`Autorisation N° : `)
  yy += isTicket ? 2.6 : 4
  doc.text(c.autorisation2, texteX + prefixW, yy)
  yy += isTicket ? 2.6 : 4
  doc.text(c.adresse, texteX, yy)
  yy += isTicket ? 2.6 : 4
  doc.text(`Tél : ${c.telephone1} / ${c.telephone2}`, texteX, yy)
  yy += isTicket ? 2.6 : 4
  doc.text(`IFU : ${c.ifu}`, texteX, yy)

  y = Math.max(yy + (isTicket ? 3 : 4), y + logoSize + (isTicket ? 3 : 4))

  // Séparateur.
  doc.setLineWidth(0.3)
  doc.line(marginX, y, pageWidth - marginX, y)
  y += 5

  // -------------------------------------------------------------------------
  // Numéro de facture + date.
  // -------------------------------------------------------------------------
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(isTicket ? 8.5 : 12)
  doc.text(`TICKETS N°: ${formatNumeroFacture(facture.numero)}`, marginX, y)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(isTicket ? 7 : 9.5)
  doc.text(`Date: ${formatDate(facture.date)}`, pageWidth - marginX, y, { align: 'right' })
  y += 5

  // -------------------------------------------------------------------------
  // Client + vendeur.
  // -------------------------------------------------------------------------
  doc.setFontSize(isTicket ? 7.5 : 10)
  const clientNom = client ? `${client.nom}${client.telephone ? ` — Tél: ${client.telephone}` : ''}` : 'Client de passage'
  doc.text(`Client: ${clientNom}`, marginX, y)
  y += 4
  doc.text(`Vendu par: ${facture.pharmacienNom || '—'}${role}`, marginX, y)
  y += 5

  // -------------------------------------------------------------------------
  // Tableau des lignes.
  // -------------------------------------------------------------------------
  const estA4 = !isTicket
  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX },
    head: [estA4 ? ['Désignation', 'Qté', 'PU (FCFA)', 'Sous-total (FCFA)'] : ['Désignation', 'Qté', 'Total']],
    body: lignes.map((l) =>
      estA4
        ? [l.designation || '—', String(l.quantite), formatMontant(l.prixUnitaire), formatMontant(l.sousTotal)]
        : [l.designation || '—', String(l.quantite), formatMontant(l.sousTotal)],
    ),
    styles: { fontSize: isTicket ? 7 : 9.5, cellPadding: 1.2, halign: 'left', valign: 'middle' },
    headStyles: { fillColor: [5, 39, 74], textColor: 255, fontStyle: 'bold', halign: 'left' },
    columnStyles: estA4
      ? {
          0: { cellWidth: contentWidth * 0.38 },
          1: { cellWidth: contentWidth * 0.12, halign: 'right' },
          2: { cellWidth: contentWidth * 0.24, halign: 'right' },
          3: { cellWidth: contentWidth * 0.26, halign: 'right' },
        }
      : {
          0: { cellWidth: contentWidth * 0.62 },
          1: { cellWidth: contentWidth * 0.13, halign: 'right' },
          2: { cellWidth: contentWidth * 0.25, halign: 'right' },
        },
  })

  y = doc.lastAutoTable.finalY + 6

  // -------------------------------------------------------------------------
  // Totaux (alignés à droite).
  // -------------------------------------------------------------------------
  const droite = (texte, hauteur) => {
    doc.text(texte, pageWidth - marginX, y, { align: 'right' })
    y += hauteur
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(isTicket ? 8.5 : 12)
  droite(`Montant TTC: ${formatMontant(facture.montantTotal)}`, isTicket ? 4.6 : 6)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(isTicket ? 7.5 : 10)
  droite(`Mode de paiement: ${libelleModePaiement(facture.modePaiement)}`, isTicket ? 4.2 : 5)

  if (isEspeces && montantRecu !== null) {
    droite(`Montant remis: ${formatMontant(montantRecu)}`, isTicket ? 4.2 : 5)
  }
  if (isEspeces && reliquat !== null) {
    droite(`Reliquat: ${formatMontant(reliquat)}`, isTicket ? 4.2 : 5)
  }

  if (facture.statut === 'annulee') {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(isTicket ? 7 : 10)
    doc.setTextColor(220, 38, 38)
    doc.text('FACTURE ANNULÉE', pageWidth / 2, y, { align: 'center' })
    doc.setTextColor(0)
    y += isTicket ? 5 : 7
  }

  // -------------------------------------------------------------------------
  // Message de pied de facture.
  // -------------------------------------------------------------------------
  y += isTicket ? 3 : 10
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(isTicket ? 7.5 : 10)
  doc.text(c.messagePied, pageWidth / 2, y, { align: 'center' })

  const nomFichier = `${(formatNumeroFacture(facture.numero) || 'facture').replace(/[^\w-]+/g, '_')}.pdf`
  doc.save(nomFichier)
}