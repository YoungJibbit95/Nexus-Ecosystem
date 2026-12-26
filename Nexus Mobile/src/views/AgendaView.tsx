import { MobilePlanningSurface } from './planning/MobilePlanningSurface'
import { useOrganizer } from './planning/organizer'

export function AgendaView({ setView }: { setView?: (view: string) => void }) {
  const { generation } = useOrganizer()
  return <MobilePlanningSurface key={generation} setView={setView} />
}
