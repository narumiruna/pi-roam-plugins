// Only GitHub.com repository names, never a host, URL, option or path segment.
export function validRepo(repo: string): boolean {
  return /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/(?!\.{1,2}$)[a-z\d._-]{1,100}$/i.test(repo)
}
