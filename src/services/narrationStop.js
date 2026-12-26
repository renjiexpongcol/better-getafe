// Leaving a page stops its reading voice. The narration code loads only with
// the pages that can read aloud, and hands over its stop function here.
let stop = null

export const onNarrationStop = callback => { stop = callback }
export const stopNarration = () => stop?.()
