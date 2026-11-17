export function lazy<T>(load: () => Promise<T>) {
  let loaded: T | undefined
  const get = async () => loaded ??= await load()
  return {
    get, here: () => loaded,
    when(start: (code: T) => (() => void) | void): () => void {
      if (loaded) return start(loaded) ?? (() => {})
      let stop: (() => void) | void, stopped = false
      void get().then(code => { if (!stopped) stop = start(code) })
      return () => { stopped = true; stop?.() }
    },
  }
}
