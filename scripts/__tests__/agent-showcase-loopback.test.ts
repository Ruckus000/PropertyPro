import { describe, expect, it } from 'vitest';
import { isLoopback } from '../agent-showcase/loopback.mts';

const PG = ['postgres:', 'postgresql:'];

describe('agent-showcase isLoopback', () => {
  it.each(['postgresql://postgres:postgres@127.0.0.1:50072/postgres', 'postgres://u:p@localhost:5432/db'])('allows %s', (url) => {
    expect(isLoopback(url, PG)).toBe(true);
  });

  it.each(['http://127.0.0.1:50071', 'http://localhost:31014', 'http://localhost:31014/'])('allows the web address %s', (url) => {
    expect(isLoopback(url, ['http:'])).toBe(true);
  });

  it.each([
    undefined,
    '',
    'not a url',
    'postgres://u:p@db.example.com:5432/postgres',
    // a local-looking string somewhere other than the host
    'postgres://u:p@db.example.com:5432/x@127.0.0.1:5432/postgres',
    'postgres://127.0.0.1:5432@db.example.com/postgres',
    'postgres://u:p@127.0.0.1.example.com:5432/postgres',
    // drivers read connection options from the query string
    'postgres://u:p@127.0.0.1:5432/postgres?host=db.example.com',
    // more than one host
    'postgres://u:p@127.0.0.1:5432,db.example.com:5432/postgres',
    // `new URL()` reads 127.0.0.1 here while postgres.js dials the first host in the list
    'postgres://x@db.example.com,y@127.0.0.1:5432/postgres',
    'postgres://x@db.example.com%2Cy@127.0.0.1:5432/postgres',
    'postgres://u:p@127.0.0.1:5432/postgres\nhost',
    'http://127.0.0.1:50071',
  ])('refuses %s', (url) => {
    expect(isLoopback(url, PG)).toBe(false);
  });
});
