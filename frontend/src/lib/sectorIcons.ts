import {
  BriefcaseIcon,
  BuildingsIcon,
  CallBellIcon,
  CircleDashedIcon,
  CpuIcon,
  FactoryIcon,
  GraduationCapIcon,
  HeartbeatIcon,
  MegaphoneIcon,
  PaletteIcon,
  type Icon,
} from '@phosphor-icons/react'
import type { Sector } from '@/components/profile/types'

/** El icono de cada sector (fase 55.3). */
export const SECTOR_ICONS: Record<Sector, Icon> = {
  technology: CpuIcon,
  health: HeartbeatIcon,
  engineering: BuildingsIcon,
  education: GraduationCapIcon,
  business: BriefcaseIcon,
  sales: MegaphoneIcon,
  creative: PaletteIcon,
  industry: FactoryIcon,
  hospitality: CallBellIcon,
  other: CircleDashedIcon,
}
