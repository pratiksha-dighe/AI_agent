export async function post(path, token, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Cannot reach the server");
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error ?? "The chat server is not available");
    throw Object.assign(error, { status: response.status });
  }
  return data;
}
