export class DomainError extends Error {
  constructor(public messageAr: string, public messageEn: string = messageAr, public code = "DOMAIN") {
    super(messageEn);
  }
}
export class ForbiddenError extends DomainError {
  constructor(messageAr = "ليس لديك صلاحية لهذا الإجراء", messageEn = "You are not authorized to perform this action") {
    super(messageAr, messageEn, "FORBIDDEN");
  }
}
export function fail(ar: string, en?: string): never {
  throw new DomainError(ar, en ?? ar);
}
