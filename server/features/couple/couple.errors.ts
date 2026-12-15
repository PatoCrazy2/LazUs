export class CoupleConflictError extends Error {
  constructor(message: string = 'Conflict: One of the users is already in an active couple') {
    super(message)
    this.name = 'CoupleConflictError'
  }
}

export class CoupleTagConflictError extends Error {
  constructor(message: string = 'Tag already claimed by another user') {
    super(message)
    this.name = 'CoupleTagConflictError'
  }
}

export class CoupleTagLimitError extends Error {
  constructor(message: string = 'Has alcanzado el límite máximo de pulseras vinculadas a tu cuenta') {
    super(message)
    this.name = 'CoupleTagLimitError'
  }
}

export class IdempotencyConflictError extends Error {
  public responseBody: any
  public responseCode: number

  constructor(responseBody: any, responseCode: number) {
    super('Idempotency conflict: operation already executed')
    this.name = 'IdempotencyConflictError'
    this.responseBody = responseBody
    this.responseCode = responseCode
  }
}
