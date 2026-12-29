import { apiRequest, ApiError } from './api';
import { deleteMeta, getMeta, setMeta } from '../db/syncMeta';

export interface AuthState {
  signedIn: boolean;
  username: string | null;
}

export interface SignInResult {
  token: string;
  username: string;
}

/** Calls the backend login endpoint. Throws ApiError / Error for the UI. */
export async function loginWithPassword(
  username: string,
  password: string,
): Promise<SignInResult> {
  const data = await apiRequest<SignInResult>('auth/login/', {
    method: 'POST',
    body: { username: username.trim(), password },
  });
  if (!data || typeof data.token !== 'string') {
    throw new ApiError('The server returned an unexpected login response.', 500);
  }
  return data;
}

/**
 * Save the token for offline use. A new sign-in deliberately resets the pull
 * cursor and the initial-upload flag: the server may have changed while the
 * device was signed out.
 */
export async function storeSignIn(result: SignInResult): Promise<void> {
  await setMeta('token', result.token);
  await setMeta('username', result.username);
  await deleteMeta('cursor');
  await deleteMeta('initial_upload_done');
  await deleteMeta('needs_sign_in');
  await deleteMeta('last_error');
}

/** Forget the token only; all local data stays on the device. */
export async function clearSignIn(): Promise<void> {
  await deleteMeta('token');
  await deleteMeta('username');
  await deleteMeta('cursor');
  await deleteMeta('initial_upload_done');
  await deleteMeta('needs_sign_in');
  await deleteMeta('last_error');
}

export async function getAuthState(): Promise<AuthState> {
  const token = await getMeta('token');
  const username = await getMeta('username');
  return { signedIn: Boolean(token), username: username ?? null };
}

export async function getToken(): Promise<string | null> {
  return (await getMeta('token')) ?? null;
}

/**
 * Tell the server to drop the token, ignoring failures: signing out locally
 * must always succeed, even offline.
 */
export async function logoutOnServer(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await apiRequest('auth/logout/', { method: 'POST', token });
  } catch {
    // Offline or expired token: local sign-out is what matters.
  }
}
