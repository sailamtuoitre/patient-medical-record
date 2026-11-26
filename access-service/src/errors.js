class ServiceError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function requireThat(condition, status, code) {
  if (!condition) throw new ServiceError(status, code);
}

module.exports = { ServiceError, requireThat };
