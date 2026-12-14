// ===========================================================================
// Service ESC/POS — impression thermique des tickets de facture.
// ---------------------------------------------------------------------------
// Génère un flux de commandes ESC/POS (standard des imprimantes thermiques)
// et l'envoie à l'imprimante via WebUSB puis, à défaut, Web Serial (Chrome /
// Edge, contexte sécurisé). Format compact type ticket de pharmacie,
// largeurs supportées : 57 mm (32 colonnes) et 80 mm (48 colonnes).
// ===========================================================================
import { TICKET_INFO } from '@/config/pharmacieConfig'
import { libelleModePaiement } from '@/utils/formatage'

// ---------------------------------------------------------------------------
// Petits helpers.
// ---------------------------------------------------------------------------
const formatNombre = (valeur) =>
  new Intl.NumberFormat('fr-FR').format(Number(valeur) || 0)

const toDate = (valeur) =>
  valeur && typeof valeur.toDate === 'function' ? valeur.toDate() : valeur

function dateHeure(valeur) {
  const d = toDate(valeur)
  if (!d || Number.isNaN(d.getTime())) return '…'
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

// Aplatit les accents et ligatures françaises en ASCII pur : l'ESC/POS ne
// gère pas l'UTF-8. Résultat identique sur toutes les imprimantes.
// Les caractères spéciaux sont écrits en échappements pour éviter tout souci
// d'encodage du fichier source.
const LIGATURES = {
  '\u0153': 'oe', '\u0152': 'OE', '\u00e6': 'ae', '\u00c6': 'AE', '\u20ac': 'EUR', '\u00df': 'ss',
  '\u2014': '-', '\u2013': '-', '\u2026': '...',
  // Espaces insécables du formatage fr-FR ("2 000") : espace simple, sinon
  // le code > 255 est tronqué en « / » dans le flux ESC/POS.
  '\u00a0': ' ', '\u202f': ' ', '\u2009': ' ', '\u2007': ' ',
}
const plierTexte = (texte) =>
  String(texte ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0153\u0152\u00e6\u00c6\u20ac\u00df\u2014\u2013\u2026\u2019\u2018\u201c\u201d\u00a0\u202f\u2009\u2007]/g, (c) => LIGATURES[c] || "'")

// ---------------------------------------------------------------------------
// Détection du support d'impression thermique dans le navigateur.
// ---------------------------------------------------------------------------
export const supportWebUSB = () =>
  typeof navigator !== 'undefined' && Boolean(navigator.usb)

export const supportWebSerial = () =>
  typeof navigator !== 'undefined' && Boolean(navigator.serial)

export const supportThermique = () => supportWebUSB() || supportWebSerial()

// Découpe un texte en lignes ≤ largeurMax (mots, sinon par tronçons) : un nom
// long passe à la ligne au lieu de dépasser la largeur utile du ticket.
function couperTexte(texte, largeurMax) {
  const lignes = []
  let courant = ''
  for (const mot of String(texte ?? '').split(/\s+/).filter(Boolean)) {
    if (mot.length > largeurMax) {
      if (courant) lignes.push(courant)
      courant = ''
      for (let i = 0; i < mot.length; i += largeurMax) lignes.push(mot.slice(i, i + largeurMax))
      continue
    }
    const candidat = courant ? `${courant} ${mot}` : mot
    if (candidat.length <= largeurMax) courant = candidat
    else {
      lignes.push(courant)
      courant = mot
    }
  }
  if (courant || lignes.length === 0) lignes.push(courant)
  return lignes
}

// ---------------------------------------------------------------------------
// CONSTRUCTION DU TICKET ESC/POS.
// ---------------------------------------------------------------------------
// retour : { octets: Uint8Array } prêt à l'envoi.
// ---------------------------------------------------------------------------
export async function construireTicketESCPOS(facture, { largeur = 80 } = {}) {
  const colonnes = largeur === 57 ? 32 : 48
  const out = []
  const push = (...valeurs) => out.push(...valeurs)

  const texte = (s) => {
    for (const c of plierTexte(s)) push(c.charCodeAt(0))
  }

  const ligne = (s, { align = 0, bold = false, taille = 0 } = {}) => {
    push(0x1b, 0x61, align) // ESC a n : alignement
    push(0x1b, 0x45, bold ? 1 : 0) // ESC E n : gras
    push(0x1d, 0x21, taille) // GS ! n : taille (0, 0x10 = double hauteur)
    texte(s)
    push(0x0a)
  }

  // Helpers de mise en page (largeur = colonnes, jamais dépassée).
  const ligneCentree = (texte, options = {}) => {
    couperTexte(plierTexte(texte), colonnes).forEach((partie) => ligne(partie, { align: 1, ...options }))
  }
  const ligneFlex = (gaucheTexte, droiteTexte = '', options = {}) => {
    const droite = plierTexte(droiteTexte)
    const gauche = plierTexte(gaucheTexte)
    if (!droite) {
      couperTexte(gauche, colonnes).forEach((partie) => ligne(partie, options))
      return
    }
    const largeurGauche = Math.max(8, colonnes - droite.length - 1)
    couperTexte(gauche, largeurGauche).forEach((partie, i) => {
      if (i === 0) {
        const espace = Math.max(1, colonnes - partie.length - droite.length)
        ligne(partie + ' '.repeat(espace) + droite, options)
      } else {
        ligne(partie, options)
      }
    })
  }

  // En-tête centré sans logo (modèle ticket 72 mm, voir TICKET_INFO).
  const c = TICKET_INFO
  ligneCentree(c.nom, { bold: true })
  ligneCentree(c.sousTitre)
  ligneCentree(c.adresse)
  ligneCentree(`Tél : ${c.telephone1} / ${c.telephone2}`)
  ligneCentree(`IFU : ${c.ifu}`)
  ligneCentree(`Aut. N° ${c.autorisation}`)

  const trait = () => ligne('-'.repeat(colonnes))
  trait()

  // Numéro de ticket + date de la vente (même ligne si elle tient, sinon empilés).
  const numero = plierTexte(`Ticket N° ${facture.numero || '—'}`)
  const date = dateHeure(facture.date)
  if (numero.length + 1 + date.length <= colonnes) {
    ligneFlex(numero, date)
  } else {
    ligne(numero)
    ligne(date)
  }

  // Client nommé uniquement (jamais « Client de passage »).
  const nomClient = facture.client?.nom?.trim()
  if (nomClient && nomClient !== 'Client de passage') {
    ligneFlex(`Client : ${nomClient}`)
  }

  trait()

  // Articles : « qté x désignation » à gauche, total de la ligne à droite.
  // Un nom long passe à la ligne suivante sans pousser le prix hors du ticket.
  for (const l of facture.lignes || []) {
    ligneFlex(
      `${Number(l.quantite) || 1} x ${l.designation || l.medicamentNom || '—'}`,
      formatNombre(l.sousTotal),
    )
  }

  trait()

  // Total, paiement intégré (Espèces : montant / Rendu), vendeur + « Merci ! ».
  ligneFlex('TOTAL', `${formatNombre(facture.montantTotal)} FCFA`, { bold: true, taille: 0x10 })
  const isEspeces = facture.modePaiement === 'especes'
  const afficherPaiement =
    (isEspeces && (facture.montantRecu != null || facture.rendu != null)) ||
    (!isEspeces && Boolean(facture.modePaiement))
  if (afficherPaiement) {
    const gauche = isEspeces && facture.montantRecu != null
      ? `Espèces : ${formatNombre(facture.montantRecu)}`
      : libelleModePaiement(facture.modePaiement)
    const droite = isEspeces && facture.rendu != null ? `Rendu : ${formatNombre(facture.rendu)}` : ''
    ligneFlex(gauche, droite)
  }
  ligneFlex(`Vendeur : ${facture.pharmacienNom || '—'}`, 'Merci !')

  if (facture.statut === 'annulee') {
    ligneCentree('FACTURE ANNULEE', { bold: true })
  }

  // Coupe partielle : la commande avance elle-même le papier jusqu'à la
  // lame (aucune ligne vide ajoutée, rouleau économisé).
  out.push(0x1d, 0x56, 0x42, 0x00) // GS V B 0 : avance et coupe (partielle)

  return { octets: Uint8Array.from(out), colonnes }
}

// ---------------------------------------------------------------------------
// Transports : WebUSB puis Web Serial.
// ---------------------------------------------------------------------------
async function envoyerWebUSB(octets) {
  if (!supportWebUSB()) throw new Error('WebUSB non disponible (Chrome/Edge requis).')
  const device = await navigator.usb.requestDevice({ filters: [] })
  await device.open()
  try {
    if (!device.configuration && device.configurations.length > 0) {
      await device.selectConfiguration(device.configurations[0].configurationValue)
    }
    const interface_ = device.configuration?.interfaces?.[0]
    if (!interface_) throw new Error('Aucune interface USB trouvée sur l\'imprimante.')
    await device.claimInterface(interface_.interfaceNumber)

    let endpoint = null
    for (const alternative of interface_.alternates) {
      endpoint =
        alternative.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk') ||
        alternative.endpoints.find((e) => e.direction === 'out')
      if (endpoint) break
    }
    if (!endpoint) throw new Error('Aucun point de sortie (bulk/interrupt) sur l\'imprimante.')

    const taille = 512
    for (let i = 0; i < octets.length; i += taille) {
      await device.transferOut(endpoint.endpointNumber, octets.subarray(i, i + taille))
    }
  } finally {
    await device.close()
  }
}

async function envoyerWebSerial(octets) {
  if (!supportWebSerial()) throw new Error('Web Serial non disponible (Chrome requis).')
  const port = await navigator.serial.requestPort()
  await port.open({ baudRate: 9600 })
  try {
    const writer = port.writable.getWriter()
    await writer.write(octets)
    writer.releaseLock()
  } finally {
    await port.close()
  }
}

// ---------------------------------------------------------------------------
// Point d'entrée : construire + imprimer le ticket.
// ---------------------------------------------------------------------------
export async function imprimerTicketThermique(facture, { largeur = 80 } = {}) {
  if (!facture) throw new Error('Facture introuvable.')

  const { octets } = await construireTicketESCPOS(facture, { largeur })

  if (supportWebUSB()) {
    await envoyerWebUSB(octets)
    return 'usb'
  }
  if (supportWebSerial()) {
    await envoyerWebSerial(octets)
    return 'serial'
  }
  const error = new Error(
    'Aucun support ESC/POS. Utilisez un navigateur récent (Chrome/Edge, en HTTPS) et connectez l\'imprimante thermique en USB, ou passez par « Imprimante système ».',
  )
  error.code = 'escpos-indisponible'
  throw error
}