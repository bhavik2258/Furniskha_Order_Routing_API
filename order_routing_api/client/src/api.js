export async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');

  const response = await fetch(path, {
    ...options,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let data = null;

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!response.ok) {
    const details = Array.isArray(data?.details)
      ? data.details.map((item) => `${item.field}: ${item.message}`).join('; ')
      : '';
    const duplicateIds = Array.isArray(data?.duplicateIds)
      ? `Duplicate order IDs: ${data.duplicateIds.join(', ')}`
      : '';
    const message = [data?.error || `Request failed (${response.status})`, details, duplicateIds]
      .filter(Boolean)
      .join(' — ');
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }

  return { data, status: response.status };
}
