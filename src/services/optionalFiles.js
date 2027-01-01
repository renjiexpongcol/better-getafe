// Files the page can do without, such as a decoration. main.jsx reloads the page
// when a file is missing, and checks here first so that it leaves these alone.
let loading = 0

export const isLoadingOptionalFile = () => loading > 0

export async function loadOptionalFile(load) {
  loading += 1
  try { return await load() } finally { loading -= 1 }
}
