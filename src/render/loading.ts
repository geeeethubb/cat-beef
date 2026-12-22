/** Download progress for the loading poster: bytes when the server sends a length, 0/0 until done otherwise. */
export interface LoadReporter {
  progress(url: string, loaded: number, total: number): void
  done(url: string): void
}
