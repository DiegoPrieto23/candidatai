import { useEditableProfile, usePlatforms } from '@/api/queries'

/** Los primeros pasos que faltan en Inicio (perfil y dónde buscar); `null` mientras no se sabe. */
export function useFirstStepsLeft(): number | null {
  const profile = useEditableProfile()
  const platforms = usePlatforms()
  if (!profile.isSuccess || !platforms.isSuccess) return null
  return Number(!profile.data.exists) + Number(platforms.data.sources.length === 0)
}

/** Sin ningún portal en «Dónde buscar» (`false` mientras no se sabe): se marca con un punto. */
export function useNoPlatforms(): boolean {
  const { data } = usePlatforms()
  return !!data && data.sources.length === 0
}
