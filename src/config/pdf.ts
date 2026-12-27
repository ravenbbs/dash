// Impide que un PDF manipulado ejecute código en la página (CVE-2024-4367)
export const PDF_OPTIONS = { isEvalSupported: false };
