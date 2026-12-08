interface PartnerPresenceBadgeProps {
  isOnline: boolean
}

export function PartnerPresenceBadge({ isOnline }: PartnerPresenceBadgeProps) {
  if (!isOnline) {
    return null
  }

  return (
    <span
      className="glass-chip inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-ui-soft font-semibold text-emerald-700 leading-none"
      aria-label="Tu pareja está en línea"
    >
      <span className="relative flex h-2 w-2">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
      </span>
      <span>En línea</span>
    </span>
  )
}
