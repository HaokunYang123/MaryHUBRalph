import { google } from 'googleapis';
import { Readable } from 'stream';

// --- Configuration ---
const ROOT_ID = process.env.GOOGLE_ROOT_FOLDER_ID || process.env.GOOGLE_SHARED_DRIVE_ID;

// --- Folder Structure Constants ---
// Main folders at root level
export const FOLDERS = {
  UNPROCESSED: 'Unprocessed Files',
  ALL_FILES: 'All Files',
} as const;

// Cache for folder IDs to avoid repeated API calls
const folderIdCache = new Map<string, string>();

const getCredentials = () => {
  try {
    const jsonKey = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    if (!jsonKey) {
      console.error("❌ Missing GOOGLE_SERVICE_ACCOUNT_JSON");
      return {};
    }
    const credentials = JSON.parse(jsonKey);
    if (credentials.private_key) {
      credentials.private_key = credentials.private_key.replace(/\\n/g, '\n');
    }
    return credentials;
  } catch (error) {
    console.error("❌ Credentials Error:", error);
    return {};
  }
};

const auth = new google.auth.GoogleAuth({
  credentials: getCredentials(),
  scopes: ['https://www.googleapis.com/auth/drive'],
});

const drive = google.drive({ version: 'v3', auth });

// --- Helper: Find or Create Folder (Recursive for Paths) ---
// Supports paths like "All Files/Property Management/Tennessee/Repairs/Invoices"
async function findOrCreatePath(path: string): Promise<string> {
  // Check cache first
  if (folderIdCache.has(path)) {
    return folderIdCache.get(path)!;
  }
  
  const folders = path.split('/').filter(p => p.trim() !== '');
  let parentId = ROOT_ID;
  let currentPath = '';

  for (const folderName of folders) {
    currentPath = currentPath ? `${currentPath}/${folderName}` : folderName;
    
    // Check cache for this partial path
    if (folderIdCache.has(currentPath)) {
      parentId = folderIdCache.get(currentPath)!;
    } else {
      parentId = await findOrCreateSingleFolder(folderName, parentId);
      // Cache this path
      folderIdCache.set(currentPath, parentId);
    }
  }

  return parentId!;
}

// Find or create a single folder within a parent
async function findOrCreateSingleFolder(name: string, parentId?: string): Promise<string> {
  try {
    // 1. Search for existing folder
    let query = `mimeType='application/vnd.google-apps.folder' and name='${name}' and trashed=false`;
    if (parentId) {
      query += ` and '${parentId}' in parents`;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const listRequest: any = {
      q: query,
      fields: 'files(id)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    };

    const list = await drive.files.list(listRequest);

    if (list.data.files && list.data.files.length > 0) {
      return list.data.files[0].id!;
    }

    // 2. Create if not found
    console.log(`📁 Creating folder '${name}' inside '${parentId || 'Root'}'...`);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const createRequest: any = {
      requestBody: {
        name,
        mimeType: 'application/vnd.google-apps.folder',
        parents: parentId ? [parentId] : undefined
      },
      fields: 'id',
      supportsAllDrives: true,
    };

    const res = await drive.files.create(createRequest);
    return res.data.id!;
  } catch (error) {
    console.error(`❌ Folder Error (${name}):`, error);
    throw error;
  }
}

// Legacy helper - uses path system now
async function findOrCreateFolder(name: string): Promise<string> {
  return findOrCreatePath(name);
}

// --- Upload Function ---
export async function uploadFileToDrive(file: File, folderPath: string = "Inbox"): Promise<string | null> {
  try {
    // Now supports paths like "Inbox" or "Invoices/Property Invoices"
    const folderId = await findOrCreatePath(folderPath);

    const buffer = Buffer.from(await file.arrayBuffer());
    const stream = new Readable();
    stream.push(buffer);
    stream.push(null);

    const res = await drive.files.create({
      requestBody: {
        name: file.name,
        parents: [folderId],
      },
      media: {
        mimeType: file.type,
        body: stream,
      },
      fields: 'id',
      supportsAllDrives: true,
    });

    console.log(`✅ Uploaded ${file.name} (ID: ${res.data.id})`);
    return res.data.id || null;
  } catch (error) {
    console.error("❌ Upload Error:", error);
    throw error;
  }
}

// --- Move File to Folder (Supports Nested Paths) ---
export async function moveFileToFolder(fileId: string, folderPath: string): Promise<string | null> {
  try {
    // 1. Get destination folder ID (handles paths like "Invoices/Property Invoices")
    const folderId = await findOrCreatePath(folderPath);

    // 2. Get current parents to remove them
    const file = await drive.files.get({
      fileId,
      fields: 'parents',
      supportsAllDrives: true
    });

    const previousParents = file.data.parents?.join(',') || '';

    // 3. Move
    await drive.files.update({
      fileId,
      addParents: folderId,
      removeParents: previousParents,
      fields: 'id, parents',
      supportsAllDrives: true,
    });

    console.log(`✅ Moved file ${fileId} to ${folderPath}`);
    return folderId;
  } catch (error) {
    console.error('Drive Move Error:', error);
    return null;
  }
}

// --- Other Helpers ---

export async function downloadFileFromDrive(fileId: string): Promise<string | null> {
  try {
    const res = await drive.files.get(
      { fileId, alt: 'media', supportsAllDrives: true },
      { responseType: 'text' }
    );
    return res.data as string;
  } catch (error) {
    console.error('Drive Download Error:', error);
    return null;
  }
}

// --- New Folder Structure Helpers ---

/**
 * Get the Unprocessed Files folder ID (for new uploads)
 */
export async function getUnprocessedFolderId(): Promise<string | null> {
  try { 
    return await findOrCreatePath(FOLDERS.UNPROCESSED); 
  } catch { 
    return null; 
  }
}

/**
 * Get the All Files folder ID (root for processed files)
 */
export async function getAllFilesFolderId(): Promise<string | null> {
  try { 
    return await findOrCreatePath(FOLDERS.ALL_FILES); 
  } catch { 
    return null; 
  }
}

/**
 * Upload file to Unprocessed Files folder
 */
export async function uploadToUnprocessed(file: File): Promise<string | null> {
  return uploadFileToDrive(file, FOLDERS.UNPROCESSED);
}

/**
 * Move file from Unprocessed to its categorized folder in All Files
 * @param fileId - Google Drive file ID
 * @param categoryPath - Path like "Property Management/Tennessee/Repairs/Invoices"
 */
export async function moveToProcessed(fileId: string, categoryPath: string): Promise<string | null> {
  const fullPath = `${FOLDERS.ALL_FILES}/${categoryPath}`;
  return moveFileToFolder(fileId, fullPath);
}

// Legacy helpers (kept for backward compatibility)
export async function getInboxFolderId(): Promise<string | null> {
  return getUnprocessedFolderId();
}

export async function getFolderByStatus(status: 'pending' | 'processed' | 'rejected'): Promise<string | null> {
  const map = {
    pending: FOLDERS.UNPROCESSED,
    processed: FOLDERS.ALL_FILES,
    rejected: 'Rejected'
  };
  try { return await findOrCreatePath(map[status]); } catch { return null; }
}
