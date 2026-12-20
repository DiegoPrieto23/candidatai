import { useCallback, useMemo } from 'react'
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type Mutation,
  type QueryClient,
} from '@tanstack/react-query'
import { ApiError, api, unwrap, type CvEditInput, type CvRenderOptions, type ReferralStatus, type Schemas, type Stage } from './client'
import type { operations } from './schema'
import { portalLang } from '@/lib/i18n'

/** Ofertas por página en la Bandeja: 25, como el resto de listas largas. */
export const PAGE_SIZE = 25

export const keys = {
  status: ['status'] as const,
  semanticMatching: ['semantic-matching'] as const,
  prompts: ['prompts'] as const,
  jobs: (params: JobsParams) => ['jobs', params] as const,
  allJobs: ['jobs'] as const,
  // Fase 57.2: bajo `jobs`, para que cualquier cambio de etapa (que invalida `allJobs`) la refresque.
  companyApplications: (id: number) => ['jobs', 'company-applications', id] as const,
  job: (id: number) => ['job', id] as const,
  match: (id: number) => ['match', id] as const,
  requirements: (id: number) => ['requirements', id] as const,
  triage: ['triage'] as const,
  cv: (id: number) => ['cv', id] as const,
  templates: ['templates'] as const,
  uploads: ['uploads'] as const,
  defaultTemplate: ['templates', 'default'] as const,
  hiddenTemplates: ['templates', 'hidden'] as const,
  sources: ['sources'] as const,
  extension: ['extension'] as const,
  alerts: ['alerts'] as const,
  // Fase 27.4: buzones de las alertas. Leer el correo cambia su estado (último error).
  mailSources: ['mailSources'] as const,
  plaintextSecrets: ['plaintextSecrets'] as const,
  updates: ['updates'] as const,
  board: ['board'] as const,
  followups: ['followups'] as const,
  upcoming: (days: number) => ['upcoming', days] as const,
  allUpcoming: ['upcoming'] as const,
  calendar: (start: string, end: string) => ['calendar', start, end] as const,
  allCalendar: ['calendar'] as const,
  process: (id: number) => ['process', id] as const,
  /** Bajo `cv`: lo que invalida el CV (render, selección) invalida también el paquete. */
  package: (id: number) => ['cv', id, 'package'] as const,
  /** También bajo `cv`: la carta va a juego con el render seleccionado del CV. */
  letter: (id: number) => ['cv', id, 'letter'] as const,
  funnel: (since: string | null) => ['funnel', since] as const,
  flow: (since: string | null) => ['funnel', 'flow', since] as const,
  // Bajo 'funnel': lo que invalida el embudo (referencias…) invalida también la calibración.
  calibration: (since: string | null) => ['funnel', 'calibration', since] as const,
  story: ['funnel', 'story'] as const,
  context: ['context'] as const,
  // Fase 25.7b: «Mi perfil» editable. Bajo `profile`: guardar invalida todo lo del perfil.
  profile: ['profile'] as const,
  editableProfile: ['profile', 'editable'] as const,
  // Bajo `profile`: al guardar tus puestos se vuelven a pedir (los que añades dejan de sugerirse).
  roleSuggestions: ['profile', 'roleSuggestions'] as const,
  // Fase 44.6: el historial. Bajo `profile`: cada guardado lo refresca.
  profileHistory: ['profile', 'history'] as const,
  profileAction: (id: number) => ['profile', 'history', id] as const,
  // Fase 27.5: el sueldo mínimo (`private`), solo para la UI. Bajo `profile`: guardar lo refresca.
  salaryFloor: ['profile', 'salary-floor'] as const,
  pendingSector: ['profile', 'pending-sector'] as const,
  pendingCountry: ['profile', 'pending-country'] as const,
  salaryGap: (id: number) => ['profile', 'salary-gap', id] as const,
  contextDocument: (section: string) => ['context', 'document', section] as const,
  styleSamples: ['context', 'style-samples'] as const,
  sourceDocuments: (folder: SourceDocumentFolder) => ['context', 'documents', folder] as const,
  styleSampleText: (name: string) => ['context', 'style-samples', name] as const,
  apply: (id: number) => ['apply', id] as const,
  agent: ['agent'] as const,
  agentRuns: ['agent', 'runs'] as const,
  agentRunEvents: (runId: number) => ['agent', 'runs', runId, 'events'] as const,
  permissionRules: ['agent', 'permission-rules'] as const,
  searchRun: ['agent', 'search-run'] as const,
  agentTasks: ['agent', 'tasks'] as const,
  agentAgents: ['agent', 'agents'] as const,
  agentRequests: ['agent', 'requests'] as const,
  assistant: ['agent', 'assistant'] as const,
  assistantConversations: ['agent', 'assistant', 'conversations'] as const,
  assistantConversation: (id: number) => ['agent', 'assistant', 'conversation', id] as const,
  localModels: ['agent', 'local-models'] as const,
  spendTiers: ['agent', 'tiers'] as const,
  agentCosts: ['agent', 'costs'] as const,
  assessThreshold: ['agent', 'assess-threshold'] as const,
  jobCosts: (id: number) => ['jobs', id, 'costs'] as const,
  skillGaps: (days: number) => ['skill-gaps', days] as const,
  projectIdeas: ['project-ideas'] as const,
  allSkillGaps: ['skill-gaps'] as const,
  replies: (params: RepliesParams) => ['replies', params] as const,
  allReplies: ['replies'] as const,
  reply: (id: number) => ['reply', id] as const,
  drafts: (jobId: number) => ['drafts', jobId] as const,
  network: ['network'] as const,
  jobNetwork: (jobId: number) => ['network', 'job', jobId] as const,
  research: (jobId: number) => ['research', jobId] as const,
  // Bajo 'received-offers': guardar una invalida también la comparación.
  receivedOffers: ['received-offers'] as const,
  receivedOffer: (jobId: number) => ['received-offers', jobId] as const,
}

type JobsQuery = NonNullable<operations['list_jobs']['parameters']['query']>
export type JobSort = NonNullable<JobsQuery['sort']>
export type SortDirection = NonNullable<JobsQuery['dir']>

export interface JobsParams {
  /** Solo las de un tipo de fuente (`agent_browse`: las que trae tu agente de los portales). */
  source_kind?: string
  stage?: Stage
  q?: string
  page: number
  sort?: JobSort
  dir?: SortDirection
  /** Filtros de la Bandeja: modalidad, con o sin salario, con o sin encaje y encaje mínimo. */
  remote_mode?: JobsQuery['remote_mode']
  has_salary?: boolean
  has_score?: boolean
  min_score?: number
  /** Varias etapas a la vez (en «Todas»); sin ellas, todas. */
  stages?: Stage[]
  /** Solo las cerradas con este motivo. */
  close_reason?: JobsQuery['close_reason']
  /** Solo estas ofertas (fase 54.2: un grupo del resumen de una valoración). */
  ids?: number[]
  /** Origen (fase 56.2): portales (`company`: la web de la empresa) y cómo llegaron. */
  portal?: string[]
  method?: JobsQuery['method']
  /** Publicadas (o, sin fecha, vistas) hace como mucho N días. */
  max_age_days?: number
}

export function useStatus() {
  return useQuery({
    queryKey: keys.status,
    queryFn: () => unwrap(api.GET('/status')),
    // El agente cambia el estado desde fuera (extrae ofertas): se refresca solo.
    refetchInterval: 30_000,
  })
}

export function useJobs(params: JobsParams, options: { refetchInterval?: number; enabled?: boolean } = {}) {
  return useQuery({
    ...options,
    queryKey: keys.jobs(params),
    queryFn: () =>
      unwrap(
        api.GET('/jobs', {
          params: {
            query: {
              stage: params.stage,
              q: params.q || undefined,
              limit: PAGE_SIZE,
              offset: (params.page - 1) * PAGE_SIZE,
              sort: params.sort,
              dir: params.dir,
              source_kind: params.source_kind,
              remote_mode: params.remote_mode,
              has_salary: params.has_salary,
              has_score: params.has_score,
              min_score: params.min_score,
              stages: params.stages,
              close_reason: params.close_reason,
              ids: params.ids,
              portal: params.portal,
              method: params.method,
              max_age_days: params.max_age_days,
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  })
}

export function useJob(id: number) {
  return useQuery({
    queryKey: keys.job(id),
    queryFn: () => unwrap(api.GET('/jobs/{job_id}', { params: { path: { job_id: id } } })),
    enabled: Number.isInteger(id) && id > 0,
  })
}

function useInvalidateAll() {
  const client = useQueryClient()
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: keys.status }),
      client.invalidateQueries({ queryKey: keys.allJobs }),
    ])
}

export function useAddFromUrl() {
  const invalidate = useInvalidateAll()
  return useMutation({
    mutationFn: (body: Schemas['AddFromUrlBody']) => unwrap(api.POST('/jobs/url', { body })),
    onSuccess: invalidate,
  })
}

export function useAddFromText() {
  const invalidate = useInvalidateAll()
  return useMutation({
    mutationFn: (body: Schemas['AddFromTextBody']) => unwrap(api.POST('/jobs/text', { body })),
    onSuccess: invalidate,
  })
}

export function useAddNote(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (note: string) =>
      unwrap(
        api.POST('/jobs/{job_id}/events', {
          params: { path: { job_id: jobId } },
          body: { type: 'note', note },
        }),
      ),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.job(jobId) }),
        client.invalidateQueries({ queryKey: keys.process(jobId) }),
      ]),
  })
}

export function useTriage() {
  return useQuery({
    queryKey: keys.triage,
    queryFn: () => unwrap(api.GET('/triage')),
  })
}

/** Los requisitos de la oferta cruzados con el perfil (fase 49); `null` sin extracción o sin perfil. */
export function useJobRequirements(id: number, enabled = true) {
  return useQuery({
    queryKey: keys.requirements(id),
    queryFn: async () => {
      try {
        return await unwrap(api.GET('/jobs/{job_id}/requirements', { params: { path: { job_id: id } } }))
      } catch (error) {
        if (error instanceof ApiError && error.type === 'not_found') return null
        throw error
      }
    },
    enabled: enabled && Number.isInteger(id) && id > 0,
  })
}

/** Match vigente de una oferta. `null` si aún no se puede calcular (sin extracción o sin perfil). */
export function useJobMatch(id: number, enabled = true) {
  return useQuery({
    queryKey: keys.match(id),
    queryFn: async () => {
      try {
        return await unwrap(api.GET('/jobs/{job_id}/match', { params: { path: { job_id: id } } }))
      } catch (error) {
        if (error instanceof ApiError && error.type === 'not_found') return null
        throw error
      }
    },
    enabled: enabled && Number.isInteger(id) && id > 0,
  })
}

export type UserEventBody = Schemas['AddUserEventBody']

/** Aprobar, descartar (con motivo) o reabrir. Refresca la cola, la ficha y los recuentos. */
export function useJobEvent() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ jobId, body }: { jobId: number; body: UserEventBody }) =>
      unwrap(api.POST('/jobs/{job_id}/events', { params: { path: { job_id: jobId } }, body })),
    onSuccess: (_result, { jobId }) =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.status }),
        client.invalidateQueries({ queryKey: keys.allJobs }),
        client.invalidateQueries({ queryKey: keys.triage }),
        client.invalidateQueries({ queryKey: keys.alerts }),
        client.invalidateQueries({ queryKey: keys.job(jobId) }),
        client.invalidateQueries({ queryKey: keys.match(jobId) }),
        ...invalidateTracking(client, jobId),
      ]),
  })
}

/** Todo lo que cambia cuando cambia la etapa de una o muchas ofertas. */
function invalidateStages(client: ReturnType<typeof useQueryClient>, jobIds: number[]) {
  return Promise.all([
    client.invalidateQueries({ queryKey: keys.status }),
    client.invalidateQueries({ queryKey: keys.allJobs }),
    client.invalidateQueries({ queryKey: keys.triage }),
    client.invalidateQueries({ queryKey: keys.alerts }),
    ...invalidateTracking(client),
    ...jobIds.flatMap((id) => [
      client.invalidateQueries({ queryKey: keys.job(id) }),
      client.invalidateQueries({ queryKey: keys.process(id) }),
    ]),
  ])
}

/** Cambio manual de etapa (fase 56), sin el agente: una oferta, varias o todas las del filtro. */
export function useMoveJobs() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Schemas['MoveJobsBody']) => unwrap(api.POST('/jobs/stage', { body })),
    onSuccess: (result) => invalidateStages(client, result.moved),
  })
}

/** «Deshacer» un cambio manual de etapa. */
export function useUndoMoveJobs() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (changeId: string) => unwrap(api.POST('/jobs/stage/undo', { body: { change_id: changeId } })),
    onSuccess: (result) => invalidateStages(client, result.restored),
  })
}

/** Qué anotado después impide registrar un evento con fecha pasada y cómo arreglarlo. No escribe nada. */
export function useCheckJobEvent() {
  return useMutation({
    mutationFn: ({ jobId, body }: { jobId: number; body: Schemas['CheckUserEventBody'] }) =>
      unwrap(api.POST('/jobs/{job_id}/events/check', { params: { path: { job_id: jobId } }, body })),
  })
}

/** ¿Sigue abierta? (fase 16): comprueba la URL ahora (o devuelve la comprobación reciente). */
export function useCheckJobOpen() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ jobId, force = false }: { jobId: number; force?: boolean }) =>
      unwrap(api.POST('/jobs/{job_id}/check-open', { params: { path: { job_id: jobId } }, body: { force } })),
    // Una comprobación reciente devuelta tal cual no cambia nada: no hace falta recargar.
    onSuccess: (result, { jobId }) =>
      result.cached
        ? undefined
        : Promise.all([
            client.invalidateQueries({ queryKey: keys.job(jobId) }),
            client.invalidateQueries({ queryKey: keys.allJobs }),
          ]),
  })
}

/** «Sigue abierta»: quita el aviso de posible cierre (ese motivo ya no vuelve a avisar). */
export function useConfirmJobOpen() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (jobId: number) =>
      unwrap(api.POST('/jobs/{job_id}/still-open', { params: { path: { job_id: jobId } }, body: {} })),
    onSuccess: (_result, jobId) =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.job(jobId) }),
        client.invalidateQueries({ queryKey: keys.allJobs }),
      ]),
  })
}

/** Fase 56.2: portales y métodos de las ofertas de una etapa, para el filtro «Origen». */
export function useJobOrigins(params: { stage?: Stage; stages?: Stage[] }, enabled = true) {
  return useQuery({
    enabled,
    queryKey: [...keys.allJobs, 'origins', params] as const,
    queryFn: () => unwrap(api.GET('/jobs/origins', { params: { query: params } })),
  })
}

/** Ofertas que cerraste tú y han vuelto a publicarse (fase 45): el aviso de la Bandeja. */
export function useRepublishedJobs() {
  return useQuery({
    queryKey: [...keys.allJobs, 'republished'] as const,
    queryFn: () => unwrap(api.GET('/jobs/republished')),
  })
}

/**
 * Ofertas abiertas antes de enviar que pueden estar cerradas o caducadas: el aviso de la Bandeja.
 * Con `watch`, se recarga cada pocos segundos (el worker está comprobando las de la cola).
 */
export function useClosureSuspects(watch = false) {
  return useQuery({
    queryKey: [...keys.allJobs, 'closure-suspects'] as const,
    queryFn: () => unwrap(api.GET('/jobs/closure-suspects')),
    refetchInterval: watch ? 5000 : false,
  })
}

/** «Comprobar ahora»: marca las antiguas y deja en la cola del worker las comprobaciones. */
export function useCheckOpenJobs() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.POST('/jobs/check-open', { body: {} })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.allJobs }),
  })
}

/** Ofertas guardadas como duplicadas de otra (ya no se crean): el aviso de la Bandeja. */
export function useDuplicateJobs() {
  return useQuery({
    queryKey: [...keys.allJobs, 'duplicates'] as const,
    queryFn: () => unwrap(api.GET('/jobs/duplicates')),
  })
}

/** Borra las duplicadas de la vista previa que no tienen nada propio (con copia previa). */
export function useEraseDuplicates() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (jobIds: number[]) => unwrap(api.POST('/jobs/duplicates/erase', { body: { job_ids: jobIds } })),
    onSuccess: () => client.invalidateQueries(),
  })
}

/** «Ignorar» el aviso «Ha vuelto a publicarse». Reabrir va por `useJobEvent` (`reopened`). */
export function useDismissRepublished() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (jobId: number) =>
      unwrap(api.POST('/jobs/{job_id}/republished/dismiss', { params: { path: { job_id: jobId } }, body: {} })),
    onSuccess: (_result, jobId) =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.allJobs }),
        client.invalidateQueries({ queryKey: keys.job(jobId) }),
      ]),
  })
}

/** CV vigente de la oferta (contenido, verificación y renders); `cv: null` si aún no tiene.
 * `poll`: cada cuántos ms volver a pedirlo, también con la pestaña en segundo plano (avisos). */
export function useJobCv(jobId: number, enabled = true, poll?: number) {
  return useQuery({
    queryKey: keys.cv(jobId),
    queryFn: () => unwrap(api.GET('/jobs/{job_id}/cv', { params: { path: { job_id: jobId } } })),
    enabled: enabled && Number.isInteger(jobId) && jobId > 0,
    refetchInterval: poll,
    refetchIntervalInBackground: poll !== undefined,
  })
}

/** Indicaciones del CV de una oferta, que lee tu agente al redactarlo. */
export function useCvBrief(jobId: number) {
  return useQuery({
    queryKey: [...keys.cv(jobId), 'brief'] as const,
    queryFn: () => unwrap(api.GET('/jobs/{job_id}/cv/brief', { params: { path: { job_id: jobId } } })),
  })
}

export function useSaveCvBrief(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (instructions: string) =>
      unwrap(api.POST('/jobs/{job_id}/cv/brief', { params: { path: { job_id: jobId } }, body: { instructions } })),
    onSuccess: (brief) => client.setQueryData([...keys.cv(jobId), 'brief'], brief),
  })
}

/** Versiones del CV y la última corrección. Con una corrección pendiente, pregunta cada poco. */
export function useCvHistory(jobId: number) {
  return useQuery({
    queryKey: [...keys.cv(jobId), 'history'] as const,
    queryFn: () => unwrap(api.GET('/jobs/{job_id}/cv/history', { params: { path: { job_id: jobId } } })),
    refetchInterval: (query) => (query.state.data?.correction?.status === 'pending' ? 5000 : false),
  })
}

/** Lo que cambia con otra versión del CV: el propio CV (y su historia), la ficha y los recuentos. */
export function useRefreshCv(jobId: number) {
  const client = useQueryClient()
  return useCallback(
    () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.cv(jobId) }),
        client.invalidateQueries({ queryKey: keys.job(jobId) }),
        client.invalidateQueries({ queryKey: keys.status }),
      ]),
    [client, jobId],
  )
}

export function useRequestCvCorrection(jobId: number) {
  const refresh = useRefreshCv(jobId)
  return useMutation({
    mutationFn: (instruction: string) =>
      unwrap(api.POST('/jobs/{job_id}/cv/corrections', { params: { path: { job_id: jobId } }, body: { instruction } })),
    onSuccess: refresh,
  })
}

export function useCancelCvCorrection(jobId: number) {
  const refresh = useRefreshCv(jobId)
  return useMutation({
    mutationFn: (correctionId: number) =>
      unwrap(api.POST('/cv-corrections/{correction_id}/cancel', { params: { path: { correction_id: correctionId } } })),
    onSuccess: refresh,
  })
}

export function useRestoreCvVersion(jobId: number) {
  const refresh = useRefreshCv(jobId)
  return useMutation({
    mutationFn: (documentId: number) =>
      unwrap(api.POST('/documents/{document_id}/restore', { params: { path: { document_id: documentId } } })),
    onSuccess: refresh,
  })
}

export function useEditCv(jobId: number) {
  const refresh = useRefreshCv(jobId)
  return useMutation({
    mutationFn: (body: CvEditInput) =>
      unwrap(api.POST('/jobs/{job_id}/cv/edit', { params: { path: { job_id: jobId } }, body })),
    onSuccess: refresh,
  })
}

/** `polling`: mientras tu agente convierte un CV, para ver la plantilla en cuanto la guarde. */
export function useTemplates(polling = false) {
  return useQuery({
    queryKey: keys.templates,
    queryFn: () => unwrap(api.GET('/templates')),
    staleTime: 60_000,
    refetchInterval: polling ? 5_000 : false,
  })
}

/** CVs subidos para convertirlos en plantilla y si ya se importaron. */
export function useUploads(polling = false) {
  return useQuery({
    queryKey: keys.uploads,
    queryFn: () => unwrap(api.GET('/uploads')),
    // El agente importa el fichero desde fuera: se refresca solo para ver cuándo termina (más a
    // menudo mientras sabemos que lo está convirtiendo).
    refetchInterval: polling ? 5_000 : 15_000,
  })
}

export function useUploadCv() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ file, templateName }: { file: File; templateName?: string }) =>
      unwrap(
        api.POST('/uploads', {
          body: { file: file as unknown as string },
          bodySerializer: () => {
            const form = new FormData()
            form.append('file', file)
            if (templateName) form.append('template_name', templateName)
            return form
          },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.uploads }),
  })
}

export function useDeleteUpload() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => unwrap(api.DELETE('/uploads/{name}', { params: { path: { name } } }).then(withNoContent)),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.uploads }),
  })
}

/** Un 204 no trae cuerpo: `unwrap` necesita algo en `data` para no tomarlo por error. */
function withNoContent<T extends { response: Response }>(result: T): T & { data: true } {
  return result.response.ok ? { ...result, data: true, error: undefined } : (result as T & { data: true })
}

export function useDefaultTemplate() {
  return useQuery({
    queryKey: keys.defaultTemplate,
    queryFn: () => unwrap(api.GET('/templates/default')),
  })
}

/** Fija la plantilla por defecto en tu perfil (conserva comentarios) e importa la versión nueva. */
export function useSetDefaultTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (templateId: string) =>
      unwrap(api.POST('/templates/{template_id}/default', { params: { path: { template_id: templateId } } })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.defaultTemplate }),
  })
}

/** Cambia el nombre de una plantilla tuya. */
export function useRenameTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ templateId, name }: { templateId: string; name: string }) =>
      unwrap(api.PATCH('/templates/{template_id}', { params: { path: { template_id: templateId } }, body: { name } })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.templates }),
  })
}

export type TemplateImportPreview = Schemas['ImportPreview']

/** Fase 57.9a: copia una plantilla (de la app o tuya) como plantilla tuya. */
export function useDuplicateTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ templateId, name }: { templateId: string; name?: string }) =>
      unwrap(
        api.POST('/templates/{template_id}/duplicate', {
          params: { path: { template_id: templateId } },
          body: { name: name ?? null },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.templates }),
  })
}

export type TemplateStyleInput = Schemas['StyleInput']

/** Fase 57.9b: lo que se puede ajustar en una plantilla y cómo está ahora. */
export function useTemplateStyle(templateId: string | null) {
  return useQuery({
    queryKey: ['templates', 'style', templateId] as const,
    queryFn: () => unwrap(api.GET('/templates/{template_id}/style', { params: { path: { template_id: templateId! } } })),
    enabled: templateId !== null,
    staleTime: 0,
  })
}

/** Renderiza la plantilla con los ajustes del editor, sin guardarlos. */
export function usePreviewTemplateStyle() {
  return useMutation({
    mutationFn: ({ templateId, style }: { templateId: string; style: TemplateStyleInput }) =>
      unwrap(
        api.POST('/templates/{template_id}/style/preview', { params: { path: { template_id: templateId } }, body: style }),
      ),
  })
}

export function useSaveTemplateStyle() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ templateId, style }: { templateId: string; style: TemplateStyleInput }) =>
      unwrap(api.PUT('/templates/{template_id}/style', { params: { path: { template_id: templateId } }, body: style })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.templates }),
  })
}

/** Si una plantilla se puede exportar (sin datos personales) y qué imágenes lleva. */
export function useCheckTemplateExport() {
  return useMutation({
    mutationFn: (templateId: string) =>
      unwrap(api.GET('/templates/{template_id}/export/check', { params: { path: { template_id: templateId } } })),
  })
}

/** Abre un `.cai-template`, lo comprueba y genera su vista previa; aún no se añade. */
export function useStageTemplateImport() {
  return useMutation({
    mutationFn: (file: File) =>
      unwrap(
        api.POST('/templates/import', {
          body: { file: file as unknown as string },
          bodySerializer: () => {
            const form = new FormData()
            form.append('file', file)
            return form
          },
        }),
      ),
  })
}

export function useAcceptTemplateImport() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ token, name }: { token: string; name?: string }) =>
      unwrap(api.POST('/templates/import/{token}/accept', { params: { path: { token } }, body: { name: name ?? null } })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.templates }),
  })
}

export function useCancelTemplateImport() {
  return useMutation({
    mutationFn: (token: string) => unwrap(api.DELETE('/templates/import/{token}', { params: { path: { token } } })),
  })
}

/** Las plantillas de la app que eliminaste de tu lista y se pueden restaurar. */
export function useHiddenTemplates() {
  return useQuery({
    queryKey: keys.hiddenTemplates,
    queryFn: () => unwrap(api.GET('/templates/hidden')),
  })
}

/** Devuelve a tu lista una plantilla de la app que habías eliminado. */
export function useRestoreTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (templateId: string) =>
      unwrap(api.POST('/templates/{template_id}/restore', { params: { path: { template_id: templateId } } })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.templates }),
  })
}

/** Elimina una plantilla tuya y el CV subido del que salió; una de la app, la quita de tu lista. */
export function useDeleteTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (templateId: string) =>
      unwrap(api.DELETE('/templates/{template_id}', { params: { path: { template_id: templateId } } })),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.templates }),
        client.invalidateQueries({ queryKey: keys.uploads }),
        client.invalidateQueries({ queryKey: keys.defaultTemplate }),
      ]),
  })
}

/** Renderiza el CV con otras opciones (sin agente). Puede pasar a «cv_ready»: refresca la ficha. */
export function useRenderCv(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ documentId, options }: { documentId: number; options: CvRenderOptions }) =>
      unwrap(
        api.POST('/documents/{document_id}/renders', {
          params: { path: { document_id: documentId } },
          body: options,
        }),
      ),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.cv(jobId) }),
        client.invalidateQueries({ queryKey: keys.job(jobId) }),
        client.invalidateQueries({ queryKey: keys.status }),
        client.invalidateQueries({ queryKey: keys.allJobs }),
      ]),
  })
}

/** Marca el render que se enviará. No cambia la etapa. */
export function useSelectRender(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (renderId: number) =>
      unwrap(api.POST('/renders/{render_id}/select', { params: { path: { render_id: renderId } } })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.cv(jobId) }),
  })
}

// --- Fuentes: empresas con portal propio y portales (fase 09) ----------------------------------------

export function useSources() {
  return useQuery({
    queryKey: keys.sources,
    queryFn: () => unwrap(api.GET('/sources')),
    // El worker ejecuta las fuentes por su cuenta: se refresca solo.
    refetchInterval: 60_000,
  })
}

export function useAddSource() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Schemas['SourceInput']) => unwrap(api.POST('/sources', { body })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.sources }),
  })
}

/** Prueba una fuente sin guardar nada: la nueva del formulario o una guardada por su id. */
export function usePreviewSource() {
  return useMutation({
    mutationFn: (target: Schemas['SourceInput'] | number) =>
      typeof target === 'number'
        ? unwrap(api.POST('/sources/{source_id}/test', { params: { path: { source_id: target } } }))
        : unwrap(api.POST('/sources/test', { body: target })),
  })
}

export function useRunSource() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (sourceId: number) =>
      unwrap(api.POST('/sources/{source_id}/run', { params: { path: { source_id: sourceId } } })),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.sources }),
        client.invalidateQueries({ queryKey: keys.status }),
        client.invalidateQueries({ queryKey: keys.allJobs }),
      ]),
  })
}

/** Plataformas de la búsqueda con navegador del agente (fuentes `agent_browse`). */
export function usePlatforms() {
  return useQuery({
    queryKey: [...keys.sources, 'agent_browse'] as const,
    queryFn: () => unwrap(api.GET('/sources', { params: { query: { kind: 'agent_browse' } } })),
    // El agente anota sus recorridos por su cuenta: se refresca solo.
    refetchInterval: 60_000,
  })
}

/**
 * Fase 55.6: portales sugeridos para el sector y los países del perfil. Bajo `sources`: añadir una
 * plataforma los vuelve a pedir (cambia `added`).
 */
export function usePortalSuggestions(enabled = true) {
  return useQuery({
    queryKey: [...keys.sources, 'suggestions'] as const,
    queryFn: () => unwrap(api.GET('/sources/platforms/suggestions')),
    enabled,
  })
}

/** Tras cambiar de país: «Ver los portales» o «Ahora no». El aviso no vuelve hasta otro cambio. */
export function useAckPortalCountry() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.POST('/sources/platforms/suggestions/ack-country', { body: {} })),
    onSuccess: (result) => client.setQueryData([...keys.sources, 'suggestions'], result),
  })
}

/** Cambios del usuario en una plataforma. Activar LinkedIn exige `confirm_risk`. */
export function useUpdateBrowseSettings() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({
      sourceId,
      ...body
    }: { sourceId: number } & Partial<Schemas['BrowseSettingsBody']>) =>
      unwrap(
        api.POST('/sources/{source_id}/browse', {
          params: { path: { source_id: sourceId } },
          body: { confirm_risk: false, ...body },
        }),
      ),
    // También si falla: un 409 significa que otra pestaña cambió el orden (fase 27.3).
    onSettled: () => client.invalidateQueries({ queryKey: keys.sources }),
  })
}

/** «Hasta N ofertas por portal»: el mismo número para varias plataformas y para las nuevas. */
export function useSetBrowseMaxOffers() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Schemas['MaxOffersBody']) => unwrap(api.POST('/sources/browse/max-offers', { body })),
    onSettled: () => client.invalidateQueries({ queryKey: keys.sources }),
  })
}

/** Búsqueda pública de LinkedIn sin sesión (fase 22). Bajo `sources`: añadir búsquedas la cambia. */
export function useLinkedInPublic() {
  return useQuery({
    queryKey: [...keys.sources, 'linkedin-public'] as const,
    queryFn: () => unwrap(api.GET('/sources/linkedin-public')),
    refetchInterval: 60_000, // el worker la ejecuta por su cuenta
  })
}

/** Encender exige `confirm_risk`; apagar, no. */
export function useUpdateLinkedInPublic() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Partial<Schemas['LinkedInPublicSettingsBody']>) =>
      unwrap(api.POST('/sources/linkedin-public/settings', { body: { confirm_risk: false, ...body } })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.sources }),
  })
}

/** «Buscar ahora»: tarda (≥ 10 s entre peticiones) y respeta el límite de una al día. */
export function useRunLinkedInPublic() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.POST('/sources/linkedin-public/run', { body: {} })),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: keys.sources })
      client.invalidateQueries({ queryKey: keys.alerts })
      client.invalidateQueries({ queryKey: keys.status })
    },
  })
}

/** «Añadir plataforma»: una web donde el agente busca con tu navegador (LinkedIn, desactivada). */
export function useAddPlatform() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Schemas['AgentBrowseSource']) => unwrap(api.POST('/sources/platforms', { body })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.sources }),
  })
}

/** «Editar» una plataforma: su nombre y sus búsquedas. */
export function useEditPlatform() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: number; name: string; search_urls: string[] }) =>
      unwrap(api.PUT('/sources/{source_id}/platform', { params: { path: { source_id: id } }, body })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.sources }),
  })
}

// --- Avisos al usuario (captcha, login…) ---------------------------------------------------------

/** Las respuestas a avisos, para saber desde cualquier sitio cuáles se están enviando (fase 52.3). */
const answerPromptKey = ['answer-prompt'] as const

type AnswerPromptInput = {
  promptId: number
  outcome: 'done' | 'skipped'
  answer?: string
  // Fase 49.2: la tanda de skills antes del CV; desde la 54.3, con «Sí», su nivel y detalle.
  skillAnswers?: Record<string, Schemas['SkillAnswerIn']>
  doubtAnswers?: string[]
  // Fase 51.1: una tanda de `ask_user`, una respuesta por pregunta.
  questionAnswers?: { selected: string[]; rows?: string[]; text: string }[]
  // Fase 51.2: «Pedir cambios» en una propuesta del perfil.
  comment?: string
  // Fase 52.4: «Guardar los aceptados»: qué cambios entran y, en un texto, el corregido.
  selection?: Record<string, { accept: boolean; value?: string }>
}

export type AnswerAttempt = {
  promptId: number | null
  status: string
  error: unknown
  submittedAt: number
  variables: AnswerPromptInput | null
}

function answerAttempt(mutation: Mutation<unknown, Error, unknown, unknown>): AnswerAttempt {
  const variables = (mutation.state.variables as AnswerPromptInput | undefined) ?? null
  return {
    promptId: variables?.promptId ?? null,
    status: mutation.state.status,
    error: mutation.state.error,
    submittedAt: mutation.state.submittedAt,
    variables,
  }
}

/** Todos los envíos de respuestas (en curso, hechos o fallidos), del más antiguo al último. */
function useAnswerAttempts(): AnswerAttempt[] {
  return useMutationState({ filters: { mutationKey: answerPromptKey }, select: answerAttempt })
}

/**
 * Los avisos cuya respuesta se está enviando: en ningún sitio se pueden volver a contestar (fase
 * 52.3). Se cierran al momento y, si el envío falla, vuelven (con el error, `usePromptAnswerFailure`).
 */
export function useAnsweringPromptIds(): Set<number> {
  const attempts = useAnswerAttempts()
  const key = attempts
    .filter((attempt) => attempt.status === 'pending' && attempt.promptId != null)
    .map((attempt) => attempt.promptId)
    .join(',')
  return useMemo(() => new Set(key ? key.split(',').map(Number) : []), [key])
}

/**
 * El último envío de la respuesta a un aviso, si falló: su error y lo que se había contestado, para
 * que el aviso reabierto lo enseñe y no haya que escribirlo otra vez.
 */
export function usePromptAnswerFailure(promptId: number | null): AnswerAttempt | null {
  const last = useAnswerAttempts()
    .filter((attempt) => promptId != null && attempt.promptId === promptId)
    .at(-1)
  return last?.status === 'error' ? last : null
}

/** Cuándo se envió la última respuesta que no ha fallado: para el aviso «Respuesta enviada». */
export function useLastAnswerSent(): number | null {
  const last = useAnswerAttempts()
    .filter((attempt) => attempt.status !== 'error')
    .at(-1)
  return last ? last.submittedAt : null
}

type PendingPrompts = Schemas['PendingPrompts']

/**
 * Avisos que esperan tu respuesta. Se pregunta cada pocos segundos: el agente espera 5 minutos. Los
 * que se están contestando no salen, aunque una consulta llegue antes que la respuesta (fase 52.3).
 */
export function usePendingPrompts() {
  const answering = useAnsweringPromptIds()
  const select = useCallback(
    (data: PendingPrompts): PendingPrompts =>
      answering.size > 0 ? { ...data, prompts: data.prompts.filter((prompt) => !answering.has(prompt.id)) } : data,
    [answering],
  )
  return useQuery({
    queryKey: keys.prompts,
    queryFn: () => unwrap(api.GET('/prompts/pending')),
    select,
    refetchInterval: 4000,
    refetchIntervalInBackground: true,
  })
}

/** «Ya está» o «Saltar». */
export function useAnswerPrompt() {
  const client = useQueryClient()
  return useMutation({
    mutationKey: answerPromptKey,
    mutationFn: ({ promptId, outcome, answer, skillAnswers, doubtAnswers, questionAnswers, comment, selection }: AnswerPromptInput) =>
      unwrap(
        api.POST('/prompts/{prompt_id}/answer', {
          params: { path: { prompt_id: promptId } },
          body: {
            outcome,
            answer,
            skill_answers: skillAnswers,
            doubt_answers: doubtAnswers,
            question_answers: questionAnswers,
            comment,
            selection,
          },
        }),
      ),
    // Contestado: fuera de la lista ya, aunque la consulta de después no llegue (sin red, el
    // aviso volvería hasta el siguiente sondeo y se podría contestar dos veces).
    onSuccess: (_data, { promptId }) =>
      client.setQueryData<PendingPrompts>(keys.prompts, (current) =>
        current ? { ...current, prompts: current.prompts.filter((prompt) => prompt.id !== promptId) } : current,
      ),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.prompts }),
        client.invalidateQueries({ queryKey: ['apply'] }),
        // Fase 48.1b: la tarjeta de la conversación pasa a «contestada».
        client.invalidateQueries({ queryKey: keys.agentRuns }),
      ]),
  })
}

export type PermissionRule = Schemas['PermissionRuleView']

/** Lo permitido «siempre en este proyecto» desde el portal (fase 48.1b). */
export function usePermissionRules() {
  return useQuery({ queryKey: keys.permissionRules, queryFn: () => unwrap(api.GET('/agent/permission-rules')) })
}

export function useDeletePermissionRule() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (ruleId: number) =>
      unwrap(api.DELETE('/agent/permission-rules/{rule_id}', { params: { path: { rule_id: ruleId } }, body: {} })),
    onSuccess: (data) => client.setQueryData(keys.permissionRules, data),
  })
}

export function useSetSourceActive() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ sourceId, active }: { sourceId: number; active: boolean }) =>
      unwrap(
        api.POST('/sources/{source_id}/active', {
          params: { path: { source_id: sourceId } },
          body: { active },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.sources }),
  })
}

export function useSetSourceWebsite() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ sourceId, website }: { sourceId: number; website: string | null }) =>
      unwrap(
        api.POST('/sources/{source_id}/website', {
          params: { path: { source_id: sourceId } },
          body: { website },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.sources }),
  })
}

export function useSetSourceLocations() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ sourceId, locations }: { sourceId: number; locations: string[] }) =>
      unwrap(
        api.POST('/sources/{source_id}/locations', {
          params: { path: { source_id: sourceId } },
          body: { locations },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.sources }),
  })
}

// --- Alertas por correo: ofertas resumen (fase 09b) --------------------------------------------

export function useAlerts() {
  return useQuery({
    queryKey: keys.alerts,
    queryFn: () => unwrap(api.GET('/alerts')),
    // El worker lee el correo por su cuenta: se refresca solo.
    refetchInterval: 60_000,
  })
}

/** Lee ahora las alertas nuevas (IMAP en solo lectura y `data/inbox/`). */
export function usePollAlerts() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.POST('/alerts/poll')),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.alerts }),
        client.invalidateQueries({ queryKey: keys.status }),
        client.invalidateQueries({ queryKey: keys.allJobs }),
        client.invalidateQueries({ queryKey: keys.mailSources }),
      ]),
  })
}

// --- Seguimiento: kanban, ficha de proceso, hitos y contactos (fase 10) ------------------------

type Client = ReturnType<typeof useQueryClient>

/** Lo que cambia cuando se mueve un proceso: tablero, seguimientos, próximos, calendario y su ficha. */
function invalidateTracking(client: Client, jobId?: number) {
  return [
    client.invalidateQueries({ queryKey: keys.board }),
    client.invalidateQueries({ queryKey: keys.followups }),
    client.invalidateQueries({ queryKey: keys.allUpcoming }),
    client.invalidateQueries({ queryKey: keys.allCalendar }),
    ...(jobId
      ? [
          client.invalidateQueries({ queryKey: keys.process(jobId) }),
          client.invalidateQueries({ queryKey: keys.package(jobId) }),
        ]
      : []),
  ]
}

export function useBoard() {
  return useQuery({ queryKey: keys.board, queryFn: () => unwrap(api.GET('/board')) })
}

export function useFollowups(enabled = true) {
  return useQuery({
    queryKey: keys.followups,
    enabled,
    queryFn: () => unwrap(api.GET('/followups')),
    refetchInterval: 5 * 60_000,
  })
}

export function useUpcoming(days = 7, options: { enabled?: boolean; poll?: number } = {}) {
  return useQuery({
    queryKey: keys.upcoming(days),
    queryFn: () => unwrap(api.GET('/upcoming', { params: { query: { days } } })),
    enabled: options.enabled ?? true,
    refetchInterval: options.poll,
  })
}

/** Página «Calendario»: hitos y plazos de `start` a `end` (`YYYY-MM-DD`, incluidos). */
export function useCalendar(start: string, end: string) {
  return useQuery({
    queryKey: keys.calendar(start, end),
    queryFn: () => unwrap(api.GET('/calendar', { params: { query: { start, end } } })),
    placeholderData: keepPreviousData,
  })
}

export function useJobProcess(jobId: number, enabled = true, poll?: number) {
  return useQuery({
    queryKey: keys.process(jobId),
    queryFn: () =>
      unwrap(api.GET('/jobs/{job_id}/process', { params: { path: { job_id: jobId } } })),
    enabled: enabled && Number.isInteger(jobId) && jobId > 0,
    refetchInterval: poll,
    refetchIntervalInBackground: poll !== undefined,
  })
}

/** Tras un cambio en un proceso: recuentos, ficha de la oferta y seguimiento. */
function useInvalidateProcess() {
  const client = useQueryClient()
  return (jobId: number) =>
    Promise.all([
      client.invalidateQueries({ queryKey: keys.status }),
      client.invalidateQueries({ queryKey: keys.allJobs }),
      client.invalidateQueries({ queryKey: keys.job(jobId) }),
      ...invalidateTracking(client, jobId),
    ])
}

export type MilestoneCreate = Schemas['MilestoneCreate']
export type MilestoneFields = Schemas['MilestoneFields']
export type ContactFields = Schemas['ContactFields']

export function useCreateMilestone() {
  const invalidate = useInvalidateProcess()
  return useMutation({
    mutationFn: ({ jobId, body }: { jobId: number; body: MilestoneCreate }) =>
      unwrap(api.POST('/jobs/{job_id}/milestones', { params: { path: { job_id: jobId } }, body })),
    onSuccess: (_r, { jobId }) => invalidate(jobId),
  })
}

export function useUpdateMilestone(jobId: number) {
  const invalidate = useInvalidateProcess()
  return useMutation({
    mutationFn: ({ milestoneId, body }: { milestoneId: number; body: MilestoneFields }) =>
      unwrap(
        api.POST('/milestones/{milestone_id}', { params: { path: { milestone_id: milestoneId } }, body }),
      ),
    onSuccess: () => invalidate(jobId),
  })
}

/** Borra un hito anotado por error con sus eventos; la etapa de la oferta se recalcula. */
export function useDeleteMilestone(jobId: number) {
  const invalidate = useInvalidateProcess()
  return useMutation({
    mutationFn: (milestoneId: number) =>
      unwrap(api.POST('/milestones/{milestone_id}/delete', { params: { path: { milestone_id: milestoneId } } })),
    onSuccess: () => invalidate(jobId),
  })
}

/** Indicaciones de una entrevista para «Preparar» y «Simulacro». */
export function useSavePrepInstructions(jobId: number) {
  const invalidate = useInvalidateProcess()
  return useMutation({
    mutationFn: ({ milestoneId, instructions }: { milestoneId: number; instructions: string }) =>
      unwrap(
        api.POST('/milestones/{milestone_id}/prep-instructions', {
          params: { path: { milestone_id: milestoneId } },
          body: { instructions },
        }),
      ),
    onSuccess: () => invalidate(jobId),
  })
}

export function useRequestGuideCorrection(jobId: number) {
  const invalidate = useInvalidateProcess()
  return useMutation({
    mutationFn: ({ milestoneId, instruction }: { milestoneId: number; instruction: string }) =>
      unwrap(
        api.POST('/milestones/{milestone_id}/guide/correction', {
          params: { path: { milestone_id: milestoneId } },
          body: { instruction },
        }),
      ),
    onSuccess: () => invalidate(jobId),
  })
}

export function useCancelGuideCorrection(jobId: number) {
  const invalidate = useInvalidateProcess()
  return useMutation({
    mutationFn: (milestoneId: number) =>
      unwrap(
        api.POST('/milestones/{milestone_id}/guide/correction/cancel', {
          params: { path: { milestone_id: milestoneId } },
        }),
      ),
    onSuccess: () => invalidate(jobId),
  })
}

/** Qué cambió entre las versiones de la guía. La clave lleva las fechas: otra versión, otra consulta. */
export function useGuideChanges(milestoneId: number, savedAt: string, otherSavedAt: string) {
  return useQuery({
    queryKey: ['guide-changes', milestoneId, savedAt, otherSavedAt] as const,
    queryFn: () =>
      unwrap(api.GET('/milestones/{milestone_id}/guide/changes', { params: { path: { milestone_id: milestoneId } } })),
  })
}

export function useRestoreGuide(jobId: number) {
  const invalidate = useInvalidateProcess()
  return useMutation({
    mutationFn: (milestoneId: number) =>
      unwrap(api.POST('/milestones/{milestone_id}/guide/restore', { params: { path: { milestone_id: milestoneId } } })),
    onSuccess: () => invalidate(jobId),
  })
}

export function useMilestoneStatus(jobId: number) {
  const invalidate = useInvalidateProcess()
  return useMutation({
    mutationFn: ({ milestoneId, body }: { milestoneId: number; body: Schemas['MilestoneStatusChange'] }) =>
      unwrap(
        api.POST('/milestones/{milestone_id}/status', {
          params: { path: { milestone_id: milestoneId } },
          body,
        }),
      ),
    onSuccess: () => invalidate(jobId),
  })
}

export function useSaveContact(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ contactId, body }: { contactId?: number; body: ContactFields }) =>
      contactId
        ? unwrap(api.POST('/contacts/{contact_id}', { params: { path: { contact_id: contactId } }, body }))
        : unwrap(api.POST('/jobs/{job_id}/contacts', { params: { path: { job_id: jobId } }, body })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.process(jobId) }),
  })
}

export function useDeleteContact(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (contactId: number) =>
      unwrap(api.POST('/contacts/{contact_id}/delete', { params: { path: { contact_id: contactId } } })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.process(jobId) }),
  })
}

/** «¿Cómo van mis candidaturas?»: los pasos y dónde se quedó cada candidatura. Conserva la cifra anterior al cambiar de periodo. */
export function useFunnelFlow(since: string | null) {
  return useQuery({
    queryKey: keys.flow(since),
    queryFn: () => unwrap(api.GET('/stats/flow', { params: { query: { since } } })),
    placeholderData: (previous) => previous,
  })
}

export function useFunnelStats(since: string | null) {
  return useQuery({
    queryKey: keys.funnel(since),
    queryFn: () => unwrap(api.GET('/stats/funnel', { params: { query: { since } } })),
    placeholderData: keepPreviousData,
  })
}

/** «¿Acierta el score?» (fase 20): `since` es la fecha del primer envío. */
export function useCalibration(since: string | null) {
  return useQuery({
    queryKey: keys.calibration(since),
    queryFn: () => unwrap(api.GET('/stats/calibration', { params: { query: { since } } })),
    placeholderData: keepPreviousData,
  })
}

/** Toda la búsqueda en números agregados, para contarla en el README (fase 25.6). */
export function useSearchStory() {
  return useQuery({
    queryKey: keys.story,
    queryFn: () => unwrap(api.GET('/stats/story')),
  })
}

// --- Paquete de candidatura (fase 10.3) ----------------------------------------------------------

export type ScreeningAnswer = Schemas['ScreeningAnswer']

export function useJobPackage(jobId: number, enabled = true) {
  return useQuery({
    queryKey: keys.package(jobId),
    queryFn: () =>
      unwrap(api.GET('/jobs/{job_id}/package', { params: { path: { job_id: jobId } } })),
    enabled: enabled && Number.isInteger(jobId) && jobId > 0,
  })
}

/** Guarda la edición del usuario: un documento nuevo «Editadas por ti». No envía nada. */
export function useSaveAnswers(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (answers: ScreeningAnswer[]) =>
      unwrap(
        api.POST('/jobs/{job_id}/answers', { params: { path: { job_id: jobId } }, body: { answers } }),
      ),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.package(jobId) }),
        client.invalidateQueries({ queryKey: keys.process(jobId) }),
        client.invalidateQueries({ queryKey: keys.job(jobId) }),
      ]),
  })
}

// --- Carta de presentación (fase 08c) ------------------------------------------------------------

export type CoverLetterContent = Schemas['CoverLetterContent']
export type CoverLetterRenderOptions = Schemas['CoverLetterRenderOptions']
export type CoverLetterBriefInput = Schemas['CoverLetterBriefInput']

export function useJobCoverLetter(jobId: number, enabled = true) {
  return useQuery({
    queryKey: keys.letter(jobId),
    queryFn: () =>
      unwrap(api.GET('/jobs/{job_id}/cover-letter', { params: { path: { job_id: jobId } } })),
    enabled: enabled && Number.isInteger(jobId) && jobId > 0,
    // Con cambios pedidos, hasta que el agente guarde la versión nueva (como la corrección del CV).
    refetchInterval: (query) => (query.state.data?.info.correction ? 5000 : false),
  })
}

/** Fase 57.6: qué cambiar de la carta vigente; lo aplica `correct-cover-letter`. */
export function useRequestLetterCorrection(jobId: number) {
  const invalidate = useInvalidateLetter(jobId)
  return useMutation({
    mutationFn: (instruction: string) =>
      unwrap(
        api.POST('/jobs/{job_id}/cover-letter/correction', {
          params: { path: { job_id: jobId } },
          body: { instruction },
        }),
      ),
    onSuccess: () => invalidate(),
  })
}

export function useCancelLetterCorrection(jobId: number) {
  const invalidate = useInvalidateLetter(jobId)
  return useMutation({
    mutationFn: () =>
      unwrap(api.POST('/jobs/{job_id}/cover-letter/correction/cancel', { params: { path: { job_id: jobId } } })),
    onSuccess: () => invalidate(),
  })
}

/** Tras un cambio en la carta: ella, el paquete (ambos bajo `cv`), la ficha de proceso y el historial. */
function useInvalidateLetter(jobId: number) {
  const client = useQueryClient()
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: keys.cv(jobId) }),
      client.invalidateQueries({ queryKey: keys.process(jobId) }),
      client.invalidateQueries({ queryKey: keys.job(jobId) }),
    ])
}

export function useSaveLetterBrief(jobId: number) {
  const invalidate = useInvalidateLetter(jobId)
  return useMutation({
    mutationFn: (body: CoverLetterBriefInput) =>
      unwrap(
        api.POST('/jobs/{job_id}/cover-letter/brief', { params: { path: { job_id: jobId } }, body }),
      ),
    onSuccess: () => invalidate(),
  })
}

export function useRenderLetter(jobId: number) {
  const invalidate = useInvalidateLetter(jobId)
  return useMutation({
    mutationFn: ({ documentId, options }: { documentId: number; options: CoverLetterRenderOptions }) =>
      unwrap(
        api.POST('/cover-letters/{document_id}/renders', {
          params: { path: { document_id: documentId } },
          body: options,
        }),
      ),
    onSuccess: () => invalidate(),
  })
}

/** Retoque a mano: una carta nueva «Editada por ti», sin verificación. No envía nada. */
export function useSaveUserLetter(jobId: number) {
  const invalidate = useInvalidateLetter(jobId)
  return useMutation({
    mutationFn: (body: CoverLetterContent) =>
      unwrap(api.POST('/jobs/{job_id}/cover-letter', { params: { path: { job_id: jobId } }, body })),
    onSuccess: () => invalidate(),
  })
}

// --- Candidatura asistida (fase 11) --------------------------------------------------------------

/** Mientras el worker trabaja en el intento, se vuelve a preguntar cada 2 s. */
const APPLY_BUSY = new Set(['queued', 'filling', 'submitting'])

export function useAssistedApplication(jobId: number, enabled = true) {
  return useQuery({
    queryKey: keys.apply(jobId),
    queryFn: () =>
      unwrap(api.GET('/jobs/{job_id}/apply', { params: { path: { job_id: jobId } } })),
    enabled: enabled && Number.isInteger(jobId) && jobId > 0,
    refetchInterval: (query) => {
      const attempt = query.state.data?.attempt
      return attempt && (APPLY_BUSY.has(attempt.status) || attempt.pending_task) ? 2000 : false
    },
  })
}

/** Tras cambiar la etapa (enviada), se refresca todo lo que la muestra. */
export function useRefreshAfterApply(jobId: number) {
  const client = useQueryClient()
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: keys.job(jobId) }),
      client.invalidateQueries({ queryKey: keys.package(jobId) }),
      client.invalidateQueries({ queryKey: keys.process(jobId) }),
      client.invalidateQueries({ queryKey: keys.status }),
      client.invalidateQueries({ queryKey: keys.allJobs }),
      client.invalidateQueries({ queryKey: keys.board }),
    ])
}

function useApplyMutation<T>(jobId: number, call: (arg: T) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: call,
    // También tras un error (409 `stale`, `busy`…): el intento cambió y hay que verlo al día.
    onSettled: () => client.invalidateQueries({ queryKey: keys.apply(jobId) }),
  })
}

export function useOpenBrowser() {
  return useMutation({ mutationFn: () => unwrap(api.POST('/browser/open')) })
}

/**
 * Encola rellenar el formulario (o, en LinkedIn y en los portales de empleo, solo abrir la oferta).
 * Con `formUrl`, rellena esa URL: el formulario de la empresa. No envía nada.
 */
export function usePrepareApplication(jobId: number) {
  return useApplyMutation(jobId, (formUrl?: string) =>
    unwrap(
      api.POST('/jobs/{job_id}/apply/prepare', {
        params: { path: { job_id: jobId } },
        body: formUrl ? { form_url: formUrl } : undefined,
      }),
    ),
  )
}

/** «Rellenar esta página»: la pestaña que tienes delante en el navegador de CandidatAI. */
export function useFillApplicationPage(jobId: number) {
  return useApplyMutation(jobId, (attemptId: number) =>
    unwrap(api.POST('/apply/{attempt_id}/fill-page', { params: { path: { attempt_id: attemptId } } })),
  )
}

export function useRescanApplication(jobId: number) {
  return useApplyMutation(jobId, (attemptId: number) =>
    unwrap(api.POST('/apply/{attempt_id}/rescan', { params: { path: { attempt_id: attemptId } } })),
  )
}

export function useFocusApplication(jobId: number) {
  return useApplyMutation(jobId, (attemptId: number) =>
    unwrap(api.POST('/apply/{attempt_id}/focus', { params: { path: { attempt_id: attemptId } } })),
  )
}

/** Tu confirmación de envío: el nombre de la empresa y la versión del intento que revisaste. */
export function useSubmitApplication(jobId: number) {
  return useApplyMutation(
    jobId,
    ({ attemptId, company, reviewedAt }: { attemptId: number; company: string; reviewedAt: string }) =>
      unwrap(
        api.POST('/apply/{attempt_id}/submit', {
          params: { path: { attempt_id: attemptId } },
          body: { company_confirmation: company, reviewed_at: reviewedAt },
        }),
      ),
  )
}

export function useMarkApplicationSent(jobId: number) {
  const client = useQueryClient()
  const refresh = useRefreshAfterApply(jobId)
  return useMutation({
    mutationFn: () =>
      unwrap(api.POST('/jobs/{job_id}/apply/manual-done', { params: { path: { job_id: jobId } } })),
    onSuccess: () =>
      Promise.all([client.invalidateQueries({ queryKey: keys.apply(jobId) }), refresh()]),
  })
}

// --- Botones «en tu agente» -----------------------------------------------------------

export type AgentAction = Schemas['LaunchBody']['action']

/** Qué agente abren los botones (o por qué no) y las órdenes que hay. Cambia poco: sin refresco. */
export function useAgentLauncher() {
  return useQuery({ queryKey: keys.agent, queryFn: () => unwrap(api.GET('/agent')), staleTime: Infinity })
}

/** Abre tu agente en una terminal con la orden escrita. No espera a que termine. `agent`: otro
 * agente solo para esta ejecución (fase 24.4). */
export function useLaunchAgent() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: LaunchTarget & { agent?: string }) =>
      unwrap(api.POST('/agent/launch', { body: { ...body, lang: portalLang() } })),
    onSuccess: (_result, body) => {
      if (body.action === 'search-jobs') void client.invalidateQueries({ queryKey: keys.searchRun })
      void client.invalidateQueries({ queryKey: keys.agentTasks })
    },
  })
}

/** Lo que han lanzado los botones y de lo que avisa la app. Sigue preguntando sin la pestaña a la vista. */
export function useAgentTasks() {
  return useQuery({
    queryKey: keys.agentTasks,
    queryFn: () => unwrap(api.GET('/agent/tasks')),
    refetchInterval: (query) => (query.state.data?.tasks.some((task) => task.status === 'running') ? 4000 : 20000),
    refetchIntervalInBackground: true,
  })
}

/** Cierra un aviso. No para al agente. */
export function useDismissAgentTask() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (taskId: number) =>
      unwrap(api.POST('/agent/tasks/{task_id}/dismiss', { params: { path: { task_id: taskId } } })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.agentTasks }),
  })
}

/** La búsqueda de la que avisa la app. Sigue preguntando sin la pestaña a la vista: acaba cuando acaba. */
/** «Buscar ahora» (fase 45): abre la búsqueda y encola las empresas; devuelve su id para el agente. */
export function useStartSearch() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Schemas['StartSearchBody']) => unwrap(api.POST('/search/run', { body })),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.searchRun }),
        client.invalidateQueries({ queryKey: keys.sources }),
      ]),
  })
}

/** No se pudo abrir tu agente tras «Buscar ahora»: la búsqueda deja de esperarlo. */
export function useStopSearch() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (runId: number) =>
      unwrap(api.POST('/search/run/{run_id}/stop', { params: { path: { run_id: runId } }, body: {} })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.searchRun }),
  })
}

export function useSearchRun() {
  return useQuery({
    queryKey: keys.searchRun,
    queryFn: () => unwrap(api.GET('/agent/search-run')),
    refetchInterval: (query) => (query.state.data?.run?.status === 'running' ? 4000 : 20000),
    refetchIntervalInBackground: true,
  })
}

/** Cierra el aviso de una búsqueda. */
export function useDismissSearchRun() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (runId: number) =>
      unwrap(api.POST('/agent/search-run/{run_id}/dismiss', { params: { path: { run_id: runId } }, body: {} })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.searchRun }),
  })
}

// --- Elegir agente (fase 24.4) -----------------------------------------------------------------

/** Los agentes del manifiesto, tus preferencias y el agente efectivo de cada acción. */
export function useAgentsOverview() {
  return useQuery({ queryKey: keys.agentAgents, queryFn: () => unwrap(api.GET('/agent/agents')) })
}

/** Guarda las preferencias (sustituye todas). Cambia el agente de los botones: se refresca todo. */
export function useSaveAgentPreferences() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Schemas['Preferences']) => unwrap(api.PUT('/agent/preferences', { body })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.agent }),
  })
}

// --- Modelos locales y niveles de gasto (fase 24.6) ---------------------------------------------

/** El Ollama de este equipo (solo sus metadatos). No se reintenta: si no responde, es la respuesta. */
export function useLocalModels(enabled = true) {
  return useQuery({
    queryKey: keys.localModels,
    queryFn: () => unwrap(api.GET('/agent/local-models')),
    enabled,
    staleTime: 30_000,
  })
}

export type SpendTierId = Schemas['TierView']['id']

/** «Económico», «Equilibrado» y «Máximo»: lo guardado (o la propuesta) y cuál está activo. */
export function useSpendTiers() {
  return useQuery({ queryKey: keys.spendTiers, queryFn: () => unwrap(api.GET('/agent/tiers')) })
}

/** Editar, volver a la propuesta, aplicar o deshacer: cambian preferencias, se refresca `agent`. */
export function useSpendTierActions() {
  const client = useQueryClient()
  const onSuccess = () => client.invalidateQueries({ queryKey: keys.agent })
  return {
    save: useMutation({
      mutationFn: ({ tier, body }: { tier: SpendTierId; body: Schemas['TierActions'] }) =>
        unwrap(api.PUT('/agent/tiers/{tier}', { params: { path: { tier } }, body })),
      onSuccess,
    }),
    reset: useMutation({
      mutationFn: (tier: SpendTierId) => unwrap(api.POST('/agent/tiers/{tier}/reset', { params: { path: { tier } }, body: {} })),
      onSuccess,
    }),
    apply: useMutation({
      mutationFn: (tier: SpendTierId) =>
        unwrap(api.POST('/agent/tiers/{tier}/apply', { params: { path: { tier } }, body: {} })),
      onSuccess,
    }),
    undo: useMutation({
      mutationFn: () => unwrap(api.POST('/agent/tiers/undo', { body: {} })),
      onSuccess,
    }),
  }
}

// --- Coste y umbral (fase 25.4) -----------------------------------------------------------------

export function useAgentCosts() {
  return useQuery({ queryKey: keys.agentCosts, queryFn: () => unwrap(api.GET('/agent/costs')) })
}

/** Lo gastado en una oferta en segundo plano (sus ejecuciones y su parte de las de lote). */
export function useJobCosts(jobId: number) {
  return useQuery({
    queryKey: keys.jobCosts(jobId),
    queryFn: () => unwrap(api.GET('/jobs/{job_id}/costs', { params: { path: { job_id: jobId } } })),
  })
}

export function useAssessThreshold(enabled = true) {
  return useQuery({
    queryKey: keys.assessThreshold,
    queryFn: () => unwrap(api.GET('/agent/assess-threshold')),
    enabled,
  })
}

/** Cambia el umbral de «Valorar las pendientes» en segundo plano (`null`: el de `policies.yaml`). */
export function useSaveAssessThreshold() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (value: number | null) => unwrap(api.PUT('/agent/assess-threshold', { body: { value } })),
    onSuccess: (data) => {
      client.setQueryData(keys.assessThreshold, data)
      void client.invalidateQueries({ queryKey: keys.triage })
    },
  })
}

/** Similitud semántica del score: si está instalada o instalándose (entonces, cada 5 s). */
export function useSemanticMatching(enabled = true) {
  const client = useQueryClient()
  return useQuery({
    queryKey: keys.semanticMatching,
    queryFn: async () => {
      const previous = client.getQueryData<Schemas['MatchingExtraStatus']>(keys.semanticMatching)
      const data = await unwrap(api.GET('/matching/semantic'))
      // Recién instalada: los scores se recalculan con similitud; todo lo que los muestra, al día.
      // Fase 54.9: menos esta consulta, que está en marcha; invalidarla la cancelaba y repetía, y
      // la repetición volvía a ver «instalando» → «instalada» sin fin: la rueda no se iba.
      if (previous?.installing && data.installed)
        void client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== keys.semanticMatching[0] })
      return data
    },
    enabled,
    // Fase 54.9: también con la pestaña en segundo plano, y al volver a ella, aunque no toque.
    refetchInterval: (query) => (query.state.data?.installing ? 5_000 : false),
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: (query) => (query.state.data?.installing ? 'always' : true),
  })
}

/** Guarda que quieres la similitud semántica y la instala en segundo plano. */
export function useInstallSemanticMatching() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.POST('/matching/semantic/install', { body: {} })),
    onSuccess: (data) => client.setQueryData(keys.semanticMatching, data),
  })
}

// --- En segundo plano y cola de encargos (fase 19) ---------------------------------------------

export type SearchScope = Schemas['SearchScope']

type LaunchTarget = { action: AgentAction; job_id?: number; milestone_id?: number; search?: SearchScope }

/**
 * Las últimas ejecuciones en segundo plano. Mientras alguna está en cola o en curso se pregunta
 * cada 3 s (el worker guarda el progreso cada 2 s); si no, cada 20 s.
 */
export function useAgentRuns() {
  return useQuery({
    queryKey: keys.agentRuns,
    queryFn: () => unwrap(api.GET('/agent/runs', { params: { query: { limit: 20 } } })),
    refetchInterval: (query) => ((query.state.data?.active ?? 0) > 0 ? 3000 : 20000),
  })
}

/** «En segundo plano»: deja la ejecución en cola para el worker. */
export function useStartAgentRun() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: LaunchTarget & { agent?: string }) =>
      unwrap(api.POST('/agent/runs', { body: { ...body, lang: portalLang() } })),
    // El aviso sale ya, sin esperar al siguiente sondeo.
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.agentRuns }),
        client.invalidateQueries({ queryKey: keys.agentTasks }),
      ]),
  })
}

export type AgentRunEvent = Schemas['AgentRunEventView']
type RunEvents = Schemas['AgentRunEvents'] & { more: boolean }
const EVENTS_PAGE = 500

/**
 * La conversación de una ejecución en segundo plano (fase 48.1a). Cada consulta pide solo lo nuevo
 * (`after`) y lo junta con lo que ya había. Mientras está en curso, cada 1,5 s; al terminar, para.
 */
export function useAgentRunEvents(runId: number | null) {
  const client = useQueryClient()
  return useQuery({
    queryKey: keys.agentRunEvents(runId ?? 0),
    enabled: runId != null,
    queryFn: async (): Promise<RunEvents> => {
      const key = keys.agentRunEvents(runId ?? 0)
      const previous = client.getQueryData<RunEvents>(key)
      const data = await unwrap(
        api.GET('/agent/runs/{run_id}/events', {
          params: { path: { run_id: runId ?? 0 }, query: { after: previous?.last_seq ?? 0 } },
        }),
      )
      return { ...data, events: [...(previous?.events ?? []), ...data.events], more: data.events.length >= EVENTS_PAGE }
    },
    refetchInterval: (query) => {
      const data = query.state.data
      if (!data) return false
      return data.more || data.status === 'queued' || data.status === 'running' ? 1500 : false
    },
    refetchIntervalInBackground: true,
  })
}

/** Una ejecución, para abrir su conversación desde el historial de la ficha (fase 48.1c). */
export function useAgentRun(runId: number | null) {
  return useQuery({
    queryKey: [...keys.agentRuns, runId ?? 0],
    enabled: runId != null,
    queryFn: () => unwrap(api.GET('/agent/runs/{run_id}', { params: { path: { run_id: runId ?? 0 } } })),
  })
}

/** Fase 54.2: qué pasó con cada oferta de una valoración en segundo plano (solo al abrir el resumen). */
export function useAssessmentSummary(runId: number | null) {
  return useQuery({
    queryKey: [...keys.agentRuns, runId ?? 0, 'assessment-summary'],
    enabled: runId != null,
    queryFn: () =>
      unwrap(api.GET('/agent/runs/{run_id}/assessment-summary', { params: { path: { run_id: runId ?? 0 } } })),
  })
}

/**
 * Escribirle al agente desde el panel (fase 48.1c). Devuelve la conversación entera, que sustituye
 * a la guardada; si se retoma, el aviso vuelve a estar en curso.
 */
export function useSendAgentMessage(runId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (text: string) =>
      unwrap(api.POST('/agent/runs/{run_id}/messages', { params: { path: { run_id: runId } }, body: { text } })),
    onSuccess: (data) => {
      client.setQueryData(keys.agentRunEvents(runId), { ...data, more: data.events.length >= EVENTS_PAGE })
      void client.invalidateQueries({ queryKey: keys.agentTasks })
    },
  })
}

/** «Abrir en una ventana»: el botón principal abre el agente en una ventana en vez del portal. */
export function useSaveWindowPreference() {
  const client = useQueryClient()
  return useMutation({
    // Fase 48.1d: sin `window_style`, el servidor deja el que hubiera.
    mutationFn: (body: Schemas['WindowPreference']) => unwrap(api.PUT('/agent/window-preference', { body })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.agent, exact: true }),
  })
}

/** «Mostrar la ventana» (fase 48.1d): restaura la ventana del agente y, si Windows deja, la pone delante. */
export function useShowAgentTaskWindow() {
  return useMutation({
    mutationFn: (taskId: number) =>
      unwrap(api.POST('/agent/tasks/{task_id}/show-window', { params: { path: { task_id: taskId } }, body: {} })),
  })
}

export function useCancelAgentRun() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (runId: number) =>
      unwrap(api.POST('/agent/runs/{run_id}/cancel', { params: { path: { run_id: runId } }, body: {} })),
    // El aviso de arriba sigue a la ejecución: pasa a «Deteniendo…» y después a «Detenida». Una
    // petición del Asistente queda cancelada con ella (fase 53.2), y sus preguntas, sin responder.
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.agentRuns }),
        client.invalidateQueries({ queryKey: keys.agentTasks }),
        client.invalidateQueries({ queryKey: keys.assistant }),
        client.invalidateQueries({ queryKey: keys.prompts }),
      ]),
  })
}

/** «Abrir en terminal»: sigue la sesión de una ejecución terminada. */
export function useOpenAgentRun() {
  return useMutation({
    mutationFn: (runId: number) =>
      unwrap(api.POST('/agent/runs/{run_id}/open', { params: { path: { run_id: runId } }, body: {} })),
  })
}

/** «Asistente»: las conversaciones, la de actividad más reciente primero. */
export function useAssistantConversations() {
  return useQuery({
    queryKey: keys.assistantConversations,
    queryFn: () => unwrap(api.GET('/agent/assistant/conversations')),
    // Tu agente contesta desde fuera: al abrir el Asistente, siempre lo último, aunque la caché sea de hace segundos.
    refetchOnMount: 'always',
    refetchInterval: (query) => (query.state.data?.conversations.some((item) => item.active) ? 5000 : 30000),
  })
}

/** Una conversación con sus peticiones. Mientras alguna trabaja, se refresca seguido; las que
 * esperan a tu próxima sesión las cierra el agente desde fuera. */
export function useAssistantConversation(id: number | null) {
  return useQuery({
    queryKey: keys.assistantConversation(id ?? 0),
    queryFn: () => unwrap(api.GET('/agent/assistant/conversations/{conversation_id}', { params: { path: { conversation_id: id! } } })),
    enabled: id !== null,
    refetchOnMount: 'always',
    refetchInterval: (query) =>
      // En tu terminal tarda más y la ventana puede quedarse abierta: se mira con menos prisa.
      query.state.data?.requests.some((item) => item.status === 'queued' || item.status === 'running')
        ? 3000
        : query.state.data?.requests.some((item) => item.status === 'terminal')
          ? 10000
          : 20000,
  })
}

/** Envía lo que has escrito: ahora en segundo plano, ahora en una terminal aparte (tu agente no
 * trabaja en segundo plano) o como encargo para tu próxima sesión. Sin
 * `conversation_id`, empieza una conversación nueva. */
export function useAskAssistant() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { text: string; mode: 'background' | 'terminal' | 'session'; conversation_id?: number | null }) =>
      unwrap(api.POST('/agent/assistant', { body: { ...body, lang: portalLang() } })),
    onSuccess: (view) => {
      // Una conversación nueva se ve ya con su primera pregunta, sin esperar a pedirla.
      const key = keys.assistantConversation(view.conversation_id)
      if (!client.getQueryData(key)) {
        client.setQueryData(key, {
          id: view.conversation_id,
          title: view.text,
          created_at: view.created_at,
          updated_at: view.created_at,
          requests: [view],
        })
      }
      return Promise.all([
        client.invalidateQueries({ queryKey: keys.assistant }),
        client.invalidateQueries({ queryKey: keys.agentRuns }),
        client.invalidateQueries({ queryKey: keys.agentRequests }),
      ])
    },
  })
}

/** Cómo se manda algo al Asistente con el agente de ahora: en segundo plano si puede; si no, en una
 * terminal a la vista; si tampoco, como encargo para la próxima sesión. `known`: ya se sabe. */
export function useAssistantMode() {
  const launcher = useAgentLauncher()
  const action = launcher.data?.actions.find((item) => item.id === 'assistant')
  const canRunNow = action?.background_agent?.available ?? false
  const canOpenTerminal = Boolean(action?.agent?.agent && !action.agent.blocked)
  const mode: 'background' | 'terminal' | 'session' = canRunNow ? 'background' : canOpenTerminal ? 'terminal' : 'session'
  return { mode, canRunNow, canOpenTerminal, known: launcher.data !== undefined || launcher.isError, launcher }
}

/** Fase 54.4: la respuesta a una «Pregunta pendiente» de la valoración, para el Asistente. */
export function useAnswerJobQuestion(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { question: string; answer: string; mode: 'background' | 'terminal' | 'session' }) =>
      unwrap(
        api.POST('/agent/assistant/job-question/{job_id}', {
          params: { path: { job_id: jobId } },
          body: { ...body, lang: portalLang() },
        }),
      ),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.match(jobId) }),
        client.invalidateQueries({ queryKey: keys.assistant }),
        client.invalidateQueries({ queryKey: keys.agentRuns }),
        client.invalidateQueries({ queryKey: keys.agentRequests }),
      ]),
  })
}

/** Borra una conversación (con confirmación en el panel) y cancela lo que siga en marcha. */
export function useDeleteAssistantConversation() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(
        api
          .DELETE('/agent/assistant/conversations/{conversation_id}', {
            params: { path: { conversation_id: id } },
            body: {},
          })
          .then(withNoContent),
      ),
    onSuccess: (_, id) => {
      client.removeQueries({ queryKey: keys.assistantConversation(id) })
      return Promise.all([
        client.invalidateQueries({ queryKey: keys.assistant }),
        client.invalidateQueries({ queryKey: keys.agentRuns }),
        client.invalidateQueries({ queryKey: keys.agentRequests }),
      ])
    },
  })
}

/** Para la ejecución o retira el encargo. */
export function useCancelAssistantRequest() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (requestId: number) =>
      unwrap(api.POST('/agent/assistant/{request_id}/cancel', { params: { path: { request_id: requestId } }, body: {} })),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.assistant }),
        client.invalidateQueries({ queryKey: keys.agentRuns }),
        client.invalidateQueries({ queryKey: keys.agentRequests }),
      ]),
  })
}

/** Los encargos para tu próxima sesión (todos: la página separa pendientes y hechos). */
export function useAgentRequests() {
  return useQuery({
    queryKey: keys.agentRequests,
    queryFn: () => unwrap(api.GET('/agent/requests', { params: { query: { limit: 50 } } })),
    // El agente los cierra desde fuera: se refresca solo.
    refetchInterval: 20000,
  })
}

/** «Dejar para mi próxima sesión». */
export function useCreateAgentRequest() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: LaunchTarget) => unwrap(api.POST('/agent/requests', { body: { ...body, lang: portalLang() } })),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.agentRequests }),
        client.invalidateQueries({ queryKey: keys.status }),
      ]),
  })
}

export function useCancelAgentRequest() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (requestId: number) =>
      unwrap(api.POST('/agent/requests/{request_id}/cancel', { params: { path: { request_id: requestId } }, body: {} })),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.agentRequests }),
        client.invalidateQueries({ queryKey: keys.status }),
      ]),
  })
}

/** Fase 51.4: cada encargo pendiente que pueda ir sin ventana, como su propia ejecución. */
export function useLaunchAgentRequests() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.POST('/agent/requests/launch', { body: {} })),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.agentRequests }),
        client.invalidateQueries({ queryKey: keys.agentRuns }),
        client.invalidateQueries({ queryKey: keys.agentTasks }),
        client.invalidateQueries({ queryKey: keys.status }),
      ]),
  })
}

// --- Mi perfil: contexto y documentos (fase 13) ---------------------------------------------

export type FolderKind = Schemas['OpenFolderBody']['folder']

/** Estado de `data/contexto/` y `data/documentos/`. Se refresca al volver a la ventana. */
export function useContextStatus() {
  return useQuery({ queryKey: keys.context, queryFn: () => unwrap(api.GET('/context')) })
}

// --- «Mi perfil» editable (fase 25.7b) -----------------------------------------------------------

export type EditableProfile = Schemas['EditableProfile']
export type ProfileSectionName = operations['save_profile_section']['parameters']['path']['section']
export type ProfileSaveResult = Schemas['SaveResult']
export type ContextSectionName = Schemas['ContextDocument']['section']
export type ContextDocument = Schemas['ContextDocument']
export type StyleSample = Schemas['StyleSampleInfo']
export type SourceDocument = Schemas['SourceDocumentInfo']
export type SourceDocumentFolder = SourceDocument['folder']

export type ProfileMeter = Schemas['ProfileMeter']
export type MeterCheck = Schemas['MeterCheck']

/** Fase 57.7: el medidor del perfil. Va con el `file_hash`: cada guardado lo vuelve a pedir. */
export function useProfileMeter(fileHash: string | null | undefined) {
  return useQuery({
    queryKey: ['profile', 'meter', fileHash ?? null] as const,
    queryFn: () => unwrap(api.GET('/profile/meter')),
  })
}

export function useSetMeterNotApplicable() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ check, value }: { check: MeterCheck['id']; value: boolean }) =>
      unwrap(
        api.POST('/profile/meter/{check}/not-applicable', {
          params: { path: { check } },
          body: { not_applicable: value },
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ['profile', 'meter'] }),
  })
}

/** El perfil del fichero tal cual (con contacto, sin `private`) y su `file_hash`. */
export function useEditableProfile() {
  return useQuery({
    queryKey: keys.editableProfile,
    queryFn: () => unwrap(api.GET('/profile/editable')),
    refetchOnWindowFocus: false, // un formulario a medias no debe saltar al volver a la ventana
    // Mientras tu agente lo crea (aún sin fichero o sin importar), se ve en cuanto lo guarda. Los
    // bloques con cambios sin guardar los conservan.
    refetchInterval: (query) => (query.state.data && query.state.data.profile_version_id === null ? 5_000 : false),
  })
}

/** Títulos de lo que apruebas que tus puestos aún no cubren: «+ Añadir puesto» en «Buscar ofertas». */
export function useRoleSuggestions(enabled = true) {
  return useQuery({
    queryKey: keys.roleSuggestions,
    queryFn: () => unwrap(api.GET('/profile/role-suggestions')),
    enabled,
    staleTime: 60_000,
  })
}

export type MinimalProfile = Schemas['MinimalProfile']

/** «Empezar a mano»: crea tu perfil mínimo sin agente. Al refrescar, «Mi perfil» abre el editor. */
export function useCreateProfile() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: MinimalProfile) => unwrap(api.POST('/profile', { body })),
    onSuccess: () => void client.invalidateQueries({ queryKey: keys.profile }),
    // Ya existe (lo creó tu agente u otra pestaña): se recarga y «Mi perfil» pasa al editor.
    onError: (error) => {
      if (error instanceof ApiError && error.type === 'conflict') void client.invalidateQueries({ queryKey: keys.profile })
    },
  })
}

/** Guarda una sección. Con `dry_run`, solo el diff. Refresca el perfil, el contexto y los scores. */
export function useSaveProfileSection() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { section: ProfileSectionName; file_hash: string | null; content: unknown; dry_run?: boolean }) =>
      unwrap(
        api.PUT('/profile/sections/{section}', {
          params: { path: { section: body.section } },
          body: { file_hash: body.file_hash, content: body.content, dry_run: body.dry_run ?? false },
        }),
      ),
    onSuccess: (result) => {
      if (result.dry_run || !result.changed) return
      void client.invalidateQueries({ queryKey: keys.profile })
      void client.invalidateQueries({ queryKey: keys.defaultTemplate })
      // El sector, el país y los puestos deciden los portales sugeridos (fase 56.3).
      void client.invalidateQueries({ queryKey: [...keys.sources, 'suggestions'] })
    },
  })
}

/** Tu sueldo mínimo (`private.salary_floor_eur`). Solo la UI: el agente nunca ve la cifra. */
export function useSalaryFloor() {
  return useQuery({ queryKey: keys.salaryFloor, queryFn: () => unwrap(api.GET('/profile/salary-floor')) })
}

/** Guarda el sueldo mínimo (sin diff: es privado). Refresca el perfil y los scores. */
export function useSaveSalaryFloor() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { file_hash: string | null; salary_floor_eur: number | null; salary_floor_currency?: string }) =>
      unwrap(api.PUT('/profile/salary-floor', { body })),
    onSuccess: (result, body) => {
      if (!result.changed) return
      // La cifra nueva ya, sin esperar a la recarga (si no, el campo enseña un momento la vieja).
      const before = client.getQueryData<Schemas['SalaryFloor']>(keys.salaryFloor)
      client.setQueryData(keys.salaryFloor, {
        salary_floor_eur: body.salary_floor_eur,
        salary_floor_currency: body.salary_floor_currency ?? before?.salary_floor_currency ?? 'EUR',
        file_hash: result.file_hash,
      })
      void client.invalidateQueries({ queryKey: keys.profile })
    },
  })
}

/** El sector elegido en Primeros pasos antes de tener perfil (al crear el perfil pasa a él). */
export function usePendingSector(enabled = true) {
  return useQuery({ queryKey: keys.pendingSector, queryFn: () => unwrap(api.GET('/profile/pending-sector')), enabled })
}

export function useSavePendingSector() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Schemas['PendingSector']) => unwrap(api.PUT('/profile/pending-sector', { body })),
    onSuccess: (result) => client.setQueryData(keys.pendingSector, result),
  })
}

/** Fase 56.3: el país donde se busca, elegido en Primeros pasos antes de tener perfil. */
export function usePendingCountry(enabled = true) {
  return useQuery({ queryKey: keys.pendingCountry, queryFn: () => unwrap(api.GET('/profile/pending-country')), enabled })
}

export function useSavePendingCountry() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Schemas['PendingCountry']) => unwrap(api.PUT('/profile/pending-country', { body })),
    onSuccess: (result) => {
      client.setQueryData(keys.pendingCountry, result)
      // Los portales sugeridos dependen del país.
      void client.invalidateQueries({ queryKey: [...keys.sources, 'suggestions'] })
    },
  })
}

/** Cuánto queda el sueldo publicado de una oferta por debajo de tu mínimo (solo la UI). */
export function useSalaryGap(jobId: number, enabled: boolean) {
  return useQuery({
    queryKey: keys.salaryGap(jobId),
    queryFn: () => unwrap(api.GET('/jobs/{job_id}/salary-gap', { params: { path: { job_id: jobId } } })),
    enabled,
  })
}

export function useUndoProfile() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (fileHash: string | null) => unwrap(api.POST('/profile/undo', { body: { file_hash: fileHash } })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.profile })
      void client.invalidateQueries({ queryKey: keys.defaultTemplate })
    },
  })
}

/** Fase 52.2: «Importarlo», cuando el fichero del perfil va por delante de la versión importada. */
export function useImportProfileFile() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (fileHash: string | null) => unwrap(api.POST('/profile/import-file', { body: { file_hash: fileHash } })),
    onSuccess: () => void client.invalidateQueries({ queryKey: keys.profile }),
  })
}

/** Fase 52.2: «Sustituirlo por uno nuevo», solo con el perfil de ejemplo (queda una copia). */
export function useRemoveExampleProfile() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (fileHash: string | null) =>
      unwrap(api.POST('/profile/remove-example', { body: { file_hash: fileHash } })),
    onSuccess: () => void client.invalidateQueries({ queryKey: keys.profile }),
  })
}

/**
 * Fase 52.2: «Borrar perfil», con el nombre escrito. No refresca nada al terminar: quien lo usa
 * enseña antes dónde quedó la copia y refresca todo al cerrar (sin perfil, «Mi perfil» cambia entera).
 */
export function useEraseProfile() {
  return useMutation({
    mutationFn: (body: { file_hash: string | null; confirm: string }) => unwrap(api.POST('/profile/erase', { body })),
  })
}

/** El historial del perfil, una fila por acción, de la más reciente a la más antigua, por páginas. */
export function useProfileHistory() {
  return useInfiniteQuery({
    queryKey: keys.profileHistory,
    queryFn: ({ pageParam }) => unwrap(api.GET('/profile/history', { params: { query: { offset: pageParam } } })),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.has_more ? pages.reduce((n, page) => n + page.actions.length, 0) : undefined),
  })
}

/** Lo que cambió una acción, por bloques, y lo que cambiaría volver a como quedó. */
export function useProfileActionChanges(id: number, enabled: boolean) {
  return useQuery({
    queryKey: keys.profileAction(id),
    queryFn: () => unwrap(api.GET('/profile/history/{action_id}', { params: { path: { action_id: id } } })),
    enabled,
  })
}

/** «Restaurar» una acción entera o, con `blocks`, solo esas secciones: una versión nueva, que se deshace. */
export function useRestoreProfileAction() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, fileHash, blocks }: { id: number; fileHash: string | null; blocks?: Schemas['ItemChange']['block'][] }) =>
      unwrap(
        api.POST('/profile/history/{action_id}/restore', {
          params: { path: { action_id: id } },
          body: { file_hash: fileHash, blocks: blocks ?? null },
        }),
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.profile })
      void client.invalidateQueries({ queryKey: keys.defaultTemplate })
    },
  })
}

export function useContextDocument(section: ContextSectionName) {
  return useQuery({
    queryKey: keys.contextDocument(section),
    queryFn: () => unwrap(api.GET('/context/{section}', { params: { path: { section } } })),
    refetchOnWindowFocus: false,
  })
}

export function useSaveContextDocument() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { section: ContextSectionName; file_hash: string | null; text: string }) =>
      unwrap(
        api.PUT('/context/{section}', {
          params: { path: { section: body.section } },
          body: { file_hash: body.file_hash, text: body.text },
        }),
      ),
    onSuccess: (document) => {
      client.setQueryData(keys.contextDocument(document.section), document)
      void client.invalidateQueries({ queryKey: keys.context, exact: true })
    },
  })
}

export function useStyleSamples() {
  return useQuery({ queryKey: keys.styleSamples, queryFn: () => unwrap(api.GET('/context/style-samples')) })
}

export function useStyleSampleText(name: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.styleSampleText(name),
    queryFn: () => unwrap(api.GET('/context/style-samples/{name}/text', { params: { path: { name } } })),
    enabled,
  })
}

/** El fichero en base64: las subidas van en JSON para que la API compruebe que vienen de la UI. */
async function toBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** Sube una muestra de estilo. */
export function useUploadStyleSample() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (file: File) =>
      unwrap(api.POST('/context/style-samples', { body: { filename: file.name, content_base64: await toBase64(file) } })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.styleSamples })
      void client.invalidateQueries({ queryKey: keys.context, exact: true })
    },
  })
}

export function useDeleteStyleSample() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (name: string) =>
      unwrap(api.DELETE('/context/style-samples/{name}', { params: { path: { name } }, body: {} })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.styleSamples })
      void client.invalidateQueries({ queryKey: keys.context, exact: true })
    },
  })
}

/** Tu CV o tu exportación de LinkedIn en `data/documentos/`, para que tu agente cree o amplíe tu perfil. */
export function useSourceDocuments(folder: SourceDocumentFolder) {
  return useQuery({
    queryKey: keys.sourceDocuments(folder),
    queryFn: () => unwrap(api.GET('/context/documents/{folder}', { params: { path: { folder } } })),
  })
}

export function useUploadSourceDocument(folder: SourceDocumentFolder) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (file: File) =>
      unwrap(
        api.POST('/context/documents/{folder}', {
          params: { path: { folder } },
          body: { filename: file.name, content_base64: await toBase64(file) },
        }),
      ),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.sourceDocuments(folder) })
      void client.invalidateQueries({ queryKey: keys.context, exact: true })
    },
  })
}

/** Abre la carpeta en el explorador; si no se puede, la respuesta trae la ruta para copiarla. */
export function useOpenFolder() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { folder: FolderKind; job_id?: number }) =>
      unwrap(api.POST('/folders/open', { body })),
    // Abrir el contexto o los documentos crea lo que falte.
    onSuccess: () => client.invalidateQueries({ queryKey: keys.context }),
  })
}

// --- Extensión «Enviar a CandidatAI» ----------------------------------------------------------

export type ExtensionStatus = Schemas['ExtensionStatus']

/** Lo que la guía de la extensión necesita de la app: su id, su versión, su carpeta y si hay token. */
export function useExtensionStatus() {
  return useQuery({
    queryKey: keys.extension,
    queryFn: () => unwrap(api.GET('/capture/extension')),
  })
}

/** «Conectar»: un token nuevo para pasárselo a la extensión (el anterior deja de valer). */
export function usePairExtension() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.POST('/capture/pair', { body: {} })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.extension }),
  })
}

// --- Huecos de skills (fase 14) ---------------------------------------------------------------

export type SkillGap = Schemas['SkillGap']
export type SkillMark = NonNullable<Schemas['MarkBody']['status']>

/** Sin perfil, la API responde 404: quien sepa que no hay perfil pasa `enabled: false`. */
export function useSkillGaps(days: number, enabled = true) {
  return useQuery({
    queryKey: keys.skillGaps(days),
    queryFn: () => unwrap(api.GET('/skills/gaps', { params: { query: { days } } })),
    placeholderData: keepPreviousData,
    enabled,
  })
}

/** «Es lo mismo que…»: el alias cambia el score de las ofertas afectadas (lo recalcula el worker). */
export function useAddSkillAlias() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { skill: string; profile_skill: string }) =>
      unwrap(api.POST('/skills/aliases', { body })),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.allSkillGaps }),
        client.invalidateQueries({ queryKey: keys.triage }),
        client.invalidateQueries({ queryKey: ['match'] }),
        client.invalidateQueries({ queryKey: keys.allJobs }),
      ]),
  })
}

/** «No la tengo», «La tengo» o quitar la marca (`null`). */
export function useSetSkillMark() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { skill: string; status: SkillMark | null }) =>
      unwrap(api.POST('/skills/marks', { body })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.allSkillGaps }),
  })
}

// --- Ideas de proyectos (fase 57.5) ------------------------------------------------------------

export type ProjectIdea = Schemas['ProjectIdeaView']
export type ProjectIdeaUserStatus = Schemas['ProjectIdeaStatusBody']['status']

export function useProjectIdeas(enabled = true) {
  return useQuery({
    queryKey: keys.projectIdeas,
    queryFn: () => unwrap(api.GET('/skills/project-ideas')),
    enabled,
  })
}

/** «En marcha», «Terminado», «Descartar» o volver a «Propuesta». */
export function useSetProjectIdeaStatus() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: ProjectIdeaUserStatus }) =>
      unwrap(api.POST('/skills/project-ideas/{idea_id}/status', { params: { path: { idea_id: id } }, body: { status } })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.projectIdeas }),
  })
}

// --- Respuestas de las empresas (fase 15) ----------------------------------------------------

export type ReplyStatus = Schemas['ReplyInboxItem']['status']
export type ReplyDecision = Schemas['ReplyDecision']

export interface RepliesParams {
  status?: ReplyStatus
  jobId?: number
}

/** Bandeja «Respuestas» (o las de una oferta con `jobId`) y los recuentos por estado. */
export function useReplies(params: RepliesParams = {}) {
  return useQuery({
    queryKey: keys.replies(params),
    queryFn: () =>
      unwrap(api.GET('/replies', { params: { query: { status: params.status, job_id: params.jobId } } })),
    // El worker lee el correo y el agente guarda propuestas por su cuenta: se refresca solo.
    refetchInterval: 60_000,
  })
}

/** Una respuesta con el texto visible del correo. */
export function useReply(id: number | null) {
  return useQuery({
    queryKey: keys.reply(id ?? 0),
    queryFn: () => unwrap(api.GET('/replies/{reply_id}', { params: { path: { reply_id: id ?? 0 } } })),
    enabled: id !== null && id > 0,
  })
}

/** Lee ahora el correo (IMAP en solo lectura y `data/inbox/respuestas/`). */
export function usePollReplies() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.POST('/replies/poll', { body: {} })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.allReplies }),
  })
}

/** Acepta la propuesta (tal cual o cambiada): registra su evento y, si lo hay, su hito. */
export function useAcceptReply() {
  const client = useQueryClient()
  const invalidate = useInvalidateProcess()
  return useMutation({
    mutationFn: ({ replyId, body }: { replyId: number; body: ReplyDecision }) =>
      unwrap(api.POST('/replies/{reply_id}/accept', { params: { path: { reply_id: replyId } }, body })),
    onSuccess: (_r, { replyId, body }) =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.allReplies }),
        client.invalidateQueries({ queryKey: keys.reply(replyId) }),
        invalidate(body.job_id),
      ]),
  })
}

/** Ignora la respuesta: no registra nada. */
export function useIgnoreReply() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (replyId: number) =>
      unwrap(api.POST('/replies/{reply_id}/ignore', { params: { path: { reply_id: replyId } }, body: {} })),
    onSuccess: (_r, replyId) =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.allReplies }),
        client.invalidateQueries({ queryKey: keys.reply(replyId) }),
      ]),
  })
}

/** «Deshacer» tras ignorar: la respuesta vuelve a pendiente. */
export function useUnignoreReply() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (replyId: number) =>
      unwrap(api.POST('/replies/{reply_id}/unignore', { params: { path: { reply_id: replyId } }, body: {} })),
    onSuccess: (_r, replyId) =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.allReplies }),
        client.invalidateQueries({ queryKey: keys.reply(replyId) }),
      ]),
  })
}

// --- Borradores de seguimiento y agradecimiento (fase 15) --------------------------------------

/** Borradores vigentes de la oferta y cuántos seguimientos llevas enviados. */
export function useJobDrafts(jobId: number, enabled = true) {
  return useQuery({
    queryKey: keys.drafts(jobId),
    queryFn: () => unwrap(api.GET('/jobs/{job_id}/drafts', { params: { path: { job_id: jobId } } })),
    enabled: enabled && Number.isInteger(jobId) && jobId > 0,
    // El agente los guarda desde fuera: se refresca solo.
    refetchInterval: 60_000,
  })
}

/** «Ya lo he enviado»: lo mandaste desde tu correo. Un seguimiento registra `followup_sent`. */
export function useMarkDraftSent(jobId: number) {
  const client = useQueryClient()
  const invalidate = useInvalidateProcess()
  return useMutation({
    mutationFn: (draftId: number) =>
      unwrap(api.POST('/drafts/{draft_id}/sent', { params: { path: { draft_id: draftId } }, body: {} })),
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: keys.drafts(jobId) }), invalidate(jobId)]),
  })
}

export function useDiscardDraft(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (draftId: number) =>
      unwrap(api.POST('/drafts/{draft_id}/discard', { params: { path: { draft_id: draftId } }, body: {} })),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.drafts(jobId) }),
  })
}

// --- Red de LinkedIn (fase 18) ------------------------------------------------------------------

export function useNetworkStatus() {
  return useQuery({ queryKey: keys.network, queryFn: () => unwrap(api.GET('/network')) })
}

/** Importa `data/documentos/linkedin/Connections.csv` (sincroniza la red). */
export function useImportNetwork() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.POST('/network/import', { body: {} })),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.network }),
        client.invalidateQueries({ queryKey: keys.allJobs }),
        client.invalidateQueries({ queryKey: keys.triage }),
      ]),
  })
}

export function useJobNetwork(jobId: number, enabled = true) {
  return useQuery({
    queryKey: keys.jobNetwork(jobId),
    queryFn: () => unwrap(api.GET('/jobs/{job_id}/network', { params: { path: { job_id: jobId } } })),
    enabled: enabled && Number.isInteger(jobId) && jobId > 0,
  })
}

/** Otras candidaturas en la empresa de una oferta (fase 57.2): en curso y cerradas tras enviarlas. */
export function useCompanyApplications(jobId: number, enabled = true) {
  return useQuery({
    queryKey: keys.companyApplications(jobId),
    queryFn: () => unwrap(api.GET('/jobs/{job_id}/company-applications', { params: { path: { job_id: jobId } } })),
    enabled: enabled && Number.isInteger(jobId) && jobId > 0,
  })
}

/** «Añadir como contacto del proceso» con su papel. */
export function useAddContactFromNetwork(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Schemas['AddFromNetwork']) =>
      unwrap(api.POST('/jobs/{job_id}/contacts/from-network', { params: { path: { job_id: jobId } }, body })),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.process(jobId) }),
        client.invalidateQueries({ queryKey: keys.jobNetwork(jobId) }),
      ]),
  })
}

/** «Referencia pedida / dada» en un contacto del proceso (o quitar la marca con `null`). */
export function useSetReferral(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ contactId, referral }: { contactId: number; referral: ReferralStatus | null }) =>
      unwrap(
        api.POST('/contacts/{contact_id}/referral', {
          params: { path: { contact_id: contactId } },
          body: { referral },
        }),
      ),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.process(jobId) }),
        client.invalidateQueries({ queryKey: ['funnel'] }),
      ]),
  })
}

// --- Dosier de empresa (fase 18) ----------------------------------------------------------------

export function useCompanyResearch(jobId: number, enabled = true) {
  return useQuery({
    queryKey: keys.research(jobId),
    queryFn: () =>
      unwrap(api.GET('/jobs/{job_id}/company-research', { params: { path: { job_id: jobId } } })),
    enabled: enabled && Number.isInteger(jobId) && jobId > 0,
    // Lo guarda el agente desde fuera: se refresca solo.
    refetchInterval: 60_000,
  })
}

/** Ficha (fase 21): la oferta recibida anotada por ti, o `null` si aún no hay. */
export function useReceivedOffer(jobId: number, enabled = true) {
  return useQuery({
    queryKey: keys.receivedOffer(jobId),
    queryFn: () =>
      unwrap(api.GET('/jobs/{job_id}/received-offer', { params: { path: { job_id: jobId } } })),
    enabled: enabled && Number.isInteger(jobId) && jobId > 0,
  })
}

function invalidateOffer(client: ReturnType<typeof useQueryClient>, jobId: number) {
  return Promise.all([
    client.invalidateQueries({ queryKey: keys.receivedOffers }),
    client.invalidateQueries({ queryKey: keys.job(jobId) }),
    client.invalidateQueries({ queryKey: keys.process(jobId) }),
    client.invalidateQueries({ queryKey: keys.board }),
  ])
}

/** Guarda la oferta recibida; si aún no había `offer_received`, la API lo registra. */
export function useSaveReceivedOffer(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Schemas['ReceivedOfferFields']) =>
      unwrap(api.POST('/jobs/{job_id}/received-offer', { params: { path: { job_id: jobId } }, body })),
    onSuccess: () => invalidateOffer(client, jobId),
  })
}

export function useDeleteReceivedOffer(jobId: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      unwrap(api.POST('/jobs/{job_id}/received-offer/delete', { params: { path: { job_id: jobId } } })),
    onSuccess: () => invalidateOffer(client, jobId),
  })
}

/** «Ofertas recibidas» en Procesos: lado a lado, con la diferencia con tu mínimo (solo la UI). */
export function useReceivedOffers() {
  return useQuery({
    queryKey: keys.receivedOffers,
    queryFn: () => unwrap(api.GET('/received-offers')),
  })
}

// --- Buzones de las alertas (fase 27.4) ----------------------------------------------

export function useMailSources() {
  return useQuery({
    queryKey: keys.mailSources,
    queryFn: () => unwrap(api.GET('/mail-sources')),
  })
}

/** Guardar una contraseña también la saca del fichero si estaba en él: los dos avisos al día. */
function invalidateMailboxes(client: QueryClient) {
  void client.invalidateQueries({ queryKey: keys.mailSources })
  void client.invalidateQueries({ queryKey: keys.plaintextSecrets })
}

/** Las contraseñas y claves que siguen en un fichero, en claro (fase 41.5): sus nombres, nunca sus valores. */
export function usePlaintextSecrets() {
  return useQuery({
    queryKey: keys.plaintextSecrets,
    queryFn: () => unwrap(api.GET('/secrets/plaintext')),
  })
}

/** Las mueve al llavero del sistema: solo al pulsarlo quien usa la app. */
export function useMoveSecretsToKeyring() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (names: string[]) => unwrap(api.POST('/secrets/move-to-keyring', { body: { names } })),
    onSuccess: () => invalidateMailboxes(client),
  })
}

/**
 * La versión en uso y la última publicada. La app pregunta a GitHub como mucho cada pocas horas;
 * aquí, una vez por visita: no corre prisa.
 */
export function useUpdateStatus(enabled = true) {
  return useQuery({
    queryKey: keys.updates,
    queryFn: () => unwrap(api.GET('/updates')),
    enabled,
    staleTime: 60 * 60_000,
    refetchOnWindowFocus: false,
  })
}

/** «Actualizar ahora», con la versión confirmada: la app se cierra y se actualiza en otra ventana. */
export function useApplyUpdate() {
  return useMutation({
    mutationFn: (version: string) => unwrap(api.POST('/updates/apply', { body: { version } })),
  })
}

export function useCreateMailSource() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: Schemas['MailSourceInput']) => unwrap(api.POST('/mail-sources', { body })),
    onSuccess: () => invalidateMailboxes(client),
  })
}

export function useUpdateMailSource() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ sourceId, ...body }: { sourceId: number } & Schemas['MailSourcePatch']) =>
      unwrap(api.PATCH('/mail-sources/{source_id}', { params: { path: { source_id: sourceId } }, body })),
    onSuccess: () => invalidateMailboxes(client),
  })
}

export function useDeleteMailSource() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (sourceId: number) =>
      unwrap(api.DELETE('/mail-sources/{source_id}', { params: { path: { source_id: sourceId } }, body: {} })),
    onSuccess: () => invalidateMailboxes(client),
  })
}

/** Prueba un buzón guardado: login y apertura de su carpeta en solo lectura. */
export function useTestMailSource(purpose: 'alerts' | 'replies' = 'alerts') {
  return useMutation({
    mutationFn: (sourceId: number) =>
      unwrap(
        api.POST('/mail-sources/{source_id}/test', {
          params: { path: { source_id: sourceId }, query: { purpose } },
          body: {},
        }),
      ),
  })
}

/** Fase 48.3: las carpetas de un buzón guardado (`LIST`, solo sus nombres), para elegirlas. */
export function useMailFolders() {
  return useMutation({
    mutationFn: (sourceId: number) =>
      unwrap(api.POST('/mail-sources/{source_id}/folders', { params: { path: { source_id: sourceId } }, body: {} })),
  })
}

/** Lo mismo antes de guardarlo, con la contraseña que se acaba de escribir. */
export function useNewMailFolders() {
  return useMutation({
    mutationFn: (body: Schemas['MailSourceInput']) => unwrap(api.POST('/mail-sources/folders', { body })),
  })
}

/** La misma prueba antes de guardarlo, con la contraseña que se acaba de escribir. */
export function useTestNewMailSource() {
  return useMutation({
    mutationFn: (body: Schemas['MailSourceInput']) => unwrap(api.POST('/mail-sources/test', { body })),
  })
}

// --- Foto del CV ---------------------------------------------------------------------------------

const PROFILE_PHOTO = ['profile-photo'] as const

export function useProfilePhoto() {
  return useQuery({ queryKey: PROFILE_PHOTO, queryFn: () => unwrap(api.GET('/profile/photo')) })
}

export type PhotoCrop = Schemas['PhotoCrop']

/** La foto ya encuadrada en el navegador; con la original y el recuadro, se puede volver a encuadrar. */
export interface PhotoUpload {
  photo: Blob
  original?: Blob
  crop?: PhotoCrop
}

export function useSaveProfilePhoto() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ photo, original, crop }: PhotoUpload) =>
      unwrap(
        api.PUT('/profile/photo', {
          body: {
            content_base64: await toBase64(photo),
            ...(original ? { original_base64: await toBase64(original) } : {}),
            ...(crop ? { crop } : {}),
          },
        }),
      ),
    onSuccess: (info) => client.setQueryData(PROFILE_PHOTO, info),
  })
}

// --- Propuestas de tu agente para el perfil (fase 41.2) -------------------------------------

export type ProfileSuggestion = Schemas['SuggestionView']
const PROFILE_SUGGESTIONS = ['profile-suggestions'] as const

/** Lo que tu agente propone para tu perfil. Mientras esperas una, se vuelve a pedir cada poco. */
export function useProfileSuggestions(waiting = false) {
  return useQuery({
    queryKey: PROFILE_SUGGESTIONS,
    queryFn: () => unwrap(api.GET('/profile/suggestions')),
    refetchInterval: waiting ? 5_000 : false,
  })
}

export function useResolveProfileSuggestion() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, outcome }: { id: number; outcome: 'used' | 'discarded' }) =>
      unwrap(
        outcome === 'used'
          ? api.POST('/profile/suggestions/{suggestion_id}/used', { params: { path: { suggestion_id: id } }, body: {} })
          : api.POST('/profile/suggestions/{suggestion_id}/discard', { params: { path: { suggestion_id: id } }, body: {} }),
      ),
    onSuccess: (data) => client.setQueryData(PROFILE_SUGGESTIONS, data),
  })
}

export function useDeleteProfilePhoto() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => unwrap(api.DELETE('/profile/photo', { body: {} })),
    onSuccess: (info) => client.setQueryData(PROFILE_PHOTO, info),
  })
}

/** Borrar una oferta con todo lo suyo (tras una copia de la base de datos). Solo la UI. */
export function useEraseJob() {
  return useMutation({
    mutationFn: ({ jobId, confirm }: { jobId: number; confirm: string }) =>
      unwrap(api.POST('/jobs/{job_id}/erase', { params: { path: { job_id: jobId } }, body: { confirm } })),
  })
}

/**
 * Tras borrar una oferta: lo suyo se olvida (su ficha ya no existe) y el resto se vuelve a pedir.
 * Se llama después de salir de la ficha, para que no la pida otra vez.
 */
export function forgetErasedJob(client: QueryClient, jobId: number) {
  const ofJob = (query: { queryKey: readonly unknown[] }) => query.queryKey[1] === jobId
  client.removeQueries({ predicate: ofJob })
  return client.invalidateQueries({ predicate: (query) => !ofJob(query) })
}

/** Vaciar todas las ofertas y candidaturas (tras una copia de la base de datos). Solo la UI. */
export function useEraseAll() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (confirm: string) => unwrap(api.POST('/data/erase', { body: { confirm } })),
    onSuccess: () => client.invalidateQueries(),
  })
}
