const endpoint = import.meta.env.VITE_MEDICAL_SERVICE_URL || "http://127.0.0.1:3001";
const messages = {
  binding_conflict: "This upload could not be linked to that record. Refresh uploads before retrying.",
  ciphertext_integrity_failed: "The stored file failed its integrity check.",
  deployment_mismatch: "The service deployment changed. Reload after restarting the frontend and service.",
  decryption_failed: "The service could not decrypt the stored file.",
  ipfs_unavailable: "The service could not read or write the encrypted file in IPFS.",
  permission_changed: "Permission was revoked or the provider was disabled before download.",
  record_not_bound: "The patient still needs to link an uploaded file to this on-chain record.",
  request_consumed: "This request was already used. Submit a new on-chain request.",
  request_expired: "The request expired. Submit a new on-chain request.",
  request_not_allowed: "The receipt does not authorize this download.",
  session_expired: "Your file session expired. Retry to sign in again.",
  upload_unavailable: "The upload expired or no longer belongs to this wallet.",
};

export async function fileApi(context, path, data, token) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (data !== undefined && !(data instanceof FormData)) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(`${endpoint}${path}`, {
      method: data === undefined ? "GET" : "POST",
      headers,
      body: data === undefined || data instanceof FormData ? data : JSON.stringify(data),
      signal: context.abort.signal,
      cache: "no-store",
    });
  } catch (error) {
    if (context.abort.signal.aborted) throw error;
    throw new Error("Could not reach the local file service. Check that it is running.");
  }
  if (!response.ok) {
    if (response.status === 401) context.session = undefined;
    const { error } = await response.json();
    throw new Error(messages[error] || `File service error: ${error}`);
  }
  return response;
}
