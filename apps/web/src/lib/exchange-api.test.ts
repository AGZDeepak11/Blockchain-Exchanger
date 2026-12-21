import { describe, expect, it } from 'vitest';
import { getApiBaseUrl, getSwaggerDocsUrl } from './exchange-api';

describe('Customer Web API Config', () => {
  it('resolves default API base URL and OpenAPI docs URL', () => {
    expect(getApiBaseUrl()).toBe('http://127.0.0.1:4000/api/v1');
    expect(getSwaggerDocsUrl()).toBe('http://127.0.0.1:4000/api/docs');
  });
});
