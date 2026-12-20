import { fileUrls } from '@/api/client'

/** Descarga el `.cai-template` de una plantilla. */
export function downloadTemplate(templateId: string) {
  const link = document.createElement('a')
  link.href = fileUrls.templateExport(templateId)
  link.download = `${templateId}.cai-template`
  document.body.appendChild(link)
  link.click()
  link.remove()
}
