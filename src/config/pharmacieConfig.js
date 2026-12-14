// ===========================================================================
// Configuration officielle de la structure « Prunelle de Dieu ».
// ---------------------------------------------------------------------------
// Infos officielles reproduites EXACTEMENT (ne pas inventer/modifier).
// Utilisée par l'en-tête de facture (écran + PDF) et l'ensemble de l'app
// pour éviter toute duplication des coordonnées.
// ===========================================================================
import logo from '@/assets/logo.png'

export const PHARMACIE_CONFIG = {
  nom: `Clinique d'Accouchement Eutocique "La Prunelle de Dieu"`,
  autorisation1: '0049/MS/DC/SGM/CI',
  autorisation2: 'DNSP/SPS/SA/05OS/GG22',
  adresse: 'Abomey-Calavi Hêvié (Sokê)',
  telephone1: '(229) 01 97 37 00 14',
  telephone2: '(229) 01 44 32 53 00',
  ifu: '0 2021 1292 4290',
  logo,
  devise: 'FCFA',
  messagePied: 'Merci de votre confiance !',
}

// Présentation du ticket thermique 80 mm (largeur utile 72 mm) : en-tête
// centré sans logo, coordonnées raccourcies du modèle de ticket. Les numéros
// (téléphones, IFU, autorisation) sont dérivés des infos officielles ci-dessus
// pour rester cohérents ; le format A4 continue d'utiliser PHARMACIE_CONFIG.
export const TICKET_INFO = {
  nom: 'CLINIQUE LA PRUNELLE DE DIEU',
  sousTitre: 'Accouchement Eutocique',
  adresse: 'Abomey-Calavi, Hêvié (Sokê)',
  telephone1: PHARMACIE_CONFIG.telephone1.replace(/^\(229\)\s*/, ''),
  telephone2: PHARMACIE_CONFIG.telephone2.replace(/^\(229\)\s*/, ''),
  ifu: PHARMACIE_CONFIG.ifu.replace(/\s+/g, ''),
  autorisation: `${PHARMACIE_CONFIG.autorisation1}/${PHARMACIE_CONFIG.autorisation2}`,
}

// Libellé de l'autorisation complète tel qu'affiché sur la facture.
export const AUTORISATION_COMPLETE = {
  prefixe: 'Autorisation N°',
  ligne1: PHARMACIE_CONFIG.autorisation1,
  ligne2: PHARMACIE_CONFIG.autorisation2,
}