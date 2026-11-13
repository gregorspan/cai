/** ASCII-only download name, e.g. "carbon-report_stavba-m_a-beton.pdf". */
export function reportFilename(project: string, variant: string, ext: 'pdf' | 'xlsx'): string {
  const slug = (s: string) =>
    s
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'x';
  return `carbon-report_${slug(project)}_${slug(variant)}.${ext}`;
}
