// ===========================================================================
// En-tête de la facture : ticket 72 mm centré sans logo (TICKET_INFO),
// A4 avec logo + coordonnées exactes (PHARMACIE_CONFIG). Rendu identique
// à l'écran (FacturePreview) et en PDF.
// ===========================================================================
import { PHARMACIE_CONFIG, TICKET_INFO } from '@/config/pharmacieConfig'
import { cn } from '@/lib/utils'

export default function EnteteFacture({ formatPDF = 'ticket' }) {
  const isTicket = formatPDF === 'ticket'
  const c = PHARMACIE_CONFIG

  // Ticket 72 mm : en-tête centré sans logo (voir .ticket-72 dans index.css).
  if (isTicket) {
    return (
      <div className="ticket-centre">
        <h1>{TICKET_INFO.nom}</h1>
        <div>{TICKET_INFO.sousTitre}</div>
        <div>{TICKET_INFO.adresse}</div>
        <div>
          Tél : {TICKET_INFO.telephone1} / {TICKET_INFO.telephone2}
        </div>
        <div className="ticket-small">IFU : {TICKET_INFO.ifu}</div>
        <div className="ticket-small">Aut. N° {TICKET_INFO.autorisation}</div>
      </div>
    )
  }

  return (
    <div className={cn('flex items-center', isTicket ? 'gap-2' : 'gap-4')}>
      <img
        src={c.logo}
        alt="Logo de la structure"
        className={cn(
          'size-20 shrink-0 object-contain',
          isTicket && 'size-[15mm]',
        )}
      />

      <div className={cn('min-w-0 flex-1', isTicket ? 'text-[7px] leading-snug' : 'text-sm leading-relaxed')}>
        <p className={cn('font-bold', isTicket ? 'text-[9px]' : 'text-xl')}>{c.nom}</p>
        <p className={isTicket ? 'font-semibold' : 'font-medium'}>
          Autorisation N° : {c.autorisation1}
        </p>
        <p className={isTicket ? 'pl-[18ch]' : 'pl-[18ch]'}>{c.autorisation2}</p>
        <p>{c.adresse}</p>
        <p>
          Tél : {c.telephone1} / {c.telephone2}
        </p>
        <p>IFU : {c.ifu}</p>
      </div>
    </div>
  )
}