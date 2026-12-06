/**
 * The id a request gets from its request key. Pure, so the send route can know
 * a starter form's reference before it draws the form, without loading the
 * database.
 */
import crypto from 'node:crypto';

/**
 * A request key becomes the request's external id, so the unique constraint on
 * that column is what makes a repeated send one request. The community and the
 * user are part of the hash: the same key from someone else, or in another
 * community, is a different request.
 */
export function externalIdForRequestKey(communityId: number, userId: string, requestKey: string): string {
  const hex = crypto
    .createHash('sha256')
    .update(`${communityId}:${userId}:${requestKey}`)
    .digest('hex')
    .slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * The reference a starter form prints in its footer, `R-XXXX-XXXX`: the first
 * eight characters of the id the request will have.
 */
export function starterReferenceFor(communityId: number, userId: string, requestKey: string): string {
  const id = externalIdForRequestKey(communityId, userId, requestKey).toUpperCase();
  return `R-${id.slice(0, 4)}-${id.slice(4, 8)}`;
}
