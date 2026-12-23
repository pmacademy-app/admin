/** The learner app stores 'module' or 'module_completion', depending on when the certificate was issued. */
export const isFullCourseCertificate = (type: string) => type === 'full_curriculum'

export const certificateTypeLabel = (type: string) => (isFullCourseCertificate(type) ? 'Full course' : 'Module')
