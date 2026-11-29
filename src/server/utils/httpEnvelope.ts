/**
 * Standard ClawStack Envelope Helpers (`{ success: true, data }` / `{ success: false, error, message }`)
 */

import type { Response } from 'express';
import { ZodError } from 'zod';
import { BlobStoreError } from '../storage/blobStore.js';

export function sendOk<T>(res: Response, data: T, status = 200): void {
  res.status(status).json({ success: true, data });
}

export function sendErr(res: Response, status: number, error: string, message: string): void {
  res.status(status).json({ success: false, error, message });
}

export function handleRouteError(res: Response, err: unknown): void {
  if (err instanceof ZodError) {
    const issue = err.issues[0];
    const field = issue?.path?.join('.') || 'payload';
    sendErr(res, 400, 'VALIDATION_ERROR', `${field}: ${issue?.message ?? 'Invalid input'}`);
    return;
  }
  if (err instanceof BlobStoreError) {
    sendErr(res, err.statusCode, 'STORAGE_ERROR', err.message);
    return;
  }
  console.error('[HermitCloud API Error]', err);
  sendErr(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred');
}
