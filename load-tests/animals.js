import http from 'k6/http';
import { check, sleep } from 'k6';

const externalBaseUrl = (__ENV.EXTERNAL_API_URL || 'http://localhost:5007').replace(/\/$/, '');
const internalBaseUrl = (__ENV.INTERNAL_API_URL || 'http://localhost:5099').replace(/\/$/, '');
const externalApiKey = __ENV.EXTERNAL_API_KEY;
const bearerToken = (__ENV.INTERNAL_BEARER_TOKEN || '').replace(/^Bearer\s+/i, '');

if (!externalApiKey) {
  throw new Error('Set EXTERNAL_API_KEY to a valid test API key.');
}

if (!bearerToken) {
  throw new Error('Set INTERNAL_BEARER_TOKEN to a valid test access token.');
}

export const options = {
  stages: [
    { duration: '1m', target: 10 },
    { duration: '2m', target: 50 },
    { duration: '2m', target: 100 },
    { duration: '3m', target: 100 },
    { duration: '1m', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<750', 'p(99)<1500'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const externalList = http.get(`${externalBaseUrl}/api/external/animals`, {
    headers: { 'X-API-Key': externalApiKey },
  });
  check(externalList, {
    'external list returns 200': (response) => response.status === 200,
    'external list returns a JSON array': (response) => {
      try {
        return Array.isArray(response.json());
      } catch {
        return false;
      }
    },
  });

  const auth = { Authorization: `Bearer ${bearerToken}` };
  const internalList = http.get(`${internalBaseUrl}/api/internal/animals`, { headers: auth });
  check(internalList, {
    'internal list returns 200': (response) => response.status === 200,
  });

  const registeredName = `Load-${__VU}-${__ITER}`;
  const createResponse = http.post(
    `${internalBaseUrl}/api/internal/animals`,
    JSON.stringify({
      registeredName,
      species: 'Canis lupus familiaris',
      category: 'Mammal',
      breed: 'Load test',
      availableForAdoption: true,
    }),
    {
      headers: {
        Authorization: auth.Authorization,
        'Content-Type': 'application/json',
      },
    },
  );
  check(createResponse, {
    'internal create returns 201': (response) => response.status === 201,
  });

  if (createResponse.status === 201) {
    let animalId;
    try {
      animalId = createResponse.json().id;
    } catch (error) {
      console.error(`Internal create returned invalid JSON: ${error}`);
    }

    check(animalId, {
      'created response contains an ID': (id) => typeof id === 'string' && id.length > 0,
    });

    if (animalId) {
      const getResponse = http.get(`${internalBaseUrl}/api/internal/animals/${animalId}`, {
        headers: auth,
      });
      check(getResponse, {
        'internal get returns the created record': (response) => {
          if (response.status !== 200) return false;
          try {
            return response.json().registeredName === registeredName;
          } catch {
            return false;
          }
        },
      });

      const deleteResponse = http.del(
        `${internalBaseUrl}/api/internal/animals/${animalId}`,
        null,
        { headers: auth },
      );
      check(deleteResponse, {
        'internal delete returns 204': (response) => response.status === 204,
      });
    }
  }

  sleep(0.1);
}
