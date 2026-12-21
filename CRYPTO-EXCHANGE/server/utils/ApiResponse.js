export function sendResponse(res, statusCode, message, data = null, meta = undefined) {
  const payload = {
    success: statusCode >= 200 && statusCode < 400,
    message,
    data,
  };
  if (meta !== undefined) {
    payload.meta = meta;
  }
  return res.status(statusCode).json(payload);
}
