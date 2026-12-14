import { useEditableProfile, usePlatforms } from '@/api/queries'
import { useBrowserSetup } from '@/lib/browserSetup'

/** Los primeros pasos que faltan en Inicio (perfil, dónde buscar y el navegador del agente); `null` mientras no se sabe. */
export function useFirstStepsLeft(): number | null {
  const profile = useEditableProfile()
  const platforms = usePlatforms()
  const setup = useBrowserSetup()
  if (!profile.isSuccess || !platforms.isSuccess) return null
  return Number(!profile.data.exists) + Number(platforms.data.sources.length === 0) + Number(setup !== null && !setup.done)
}

/** Sin ningún portal en «Dónde buscar» (`false` mientras no se sabe): se marca con un punto. */
export function useNoPlatforms(): boolean {
  const { data } = usePlatforms()
  return !!data && data.sources.length === 0
}
