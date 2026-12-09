import { drive as driveApi, auth as googleAuth } from '@googleapis/drive';

// One read-only Drive client for every route that reads the committee's Drive
// (Presentations, the Meetings schedule). It signs in as the service account
// (GOOGLE_SERVICE_ACCOUNT_EMAIL), which only sees folders shared with it.
let client;

export function getDrive() {
  if (!client) {
    const auth = new googleAuth.GoogleAuth({
      credentials: {
        client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
        private_key: (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n')
      },
      scopes: ['https://www.googleapis.com/auth/drive.readonly']
    });
    client = driveApi({ version: 'v3', auth });
  }
  return client;
}

// Every page of a files.list query.
export async function listAll(params) {
  const drive = getDrive();
  const files = [];
  let pageToken;
  do {
    const res = await drive.files.list({
      pageSize: 1000,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      ...params,
      pageToken
    });
    files.push(...(res.data.files || []));
    pageToken = res.data.nextPageToken;
  } while (pageToken);
  return files;
}

export async function downloadFile(fileId) {
  const res = await getDrive().files.get(
    { fileId, alt: 'media', supportsAllDrives: true },
    { responseType: 'arraybuffer' }
  );
  return Buffer.from(res.data);
}
