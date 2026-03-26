export class AppError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class CanvasApiError extends AppError {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly canvasUrl: string,
  ) {
    super(message, 'CANVAS_API_ERROR', statusCode);
    this.name = 'CanvasApiError';
  }
}

export class EncryptionError extends AppError {
  constructor(message: string) {
    super(message, 'ENCRYPTION_ERROR');
    this.name = 'EncryptionError';
  }
}

export class RateLimitError extends AppError {
  constructor(
    public readonly retryAfterMs: number,
    canvasUrl: string,
  ) {
    super(`Rate limited by Canvas API at ${canvasUrl}`, 'RATE_LIMIT', 403);
    this.name = 'RateLimitError';
  }
}
