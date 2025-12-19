
import { SpreadsheetInfo, SheetData, SpreadsheetFile } from '../types';

const SHEETS_BASE_URL = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_BASE_URL = 'https://www.googleapis.com/drive/v3/files';

export class GoogleSheetsService {
  private accessToken: string;

  constructor(accessToken: string) {
    this.accessToken = accessToken;
  }

  private async fetchWithAuth(url: string, options: RequestInit = {}) {
    const response = await fetch(url, {
      ...options,
      headers: {
        ...options.headers,
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      let errorMessage = 'API error';
      try {
        const error = await response.json();
        errorMessage = error.error?.message || errorMessage;
      } catch (e) {}
      throw new Error(errorMessage);
    }

    return response.json();
  }

  async listSpreadsheets(): Promise<SpreadsheetFile[]> {
    const query = encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet' and trashed=false");
    const data = await this.fetchWithAuth(`${DRIVE_BASE_URL}?q=${query}&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime)`);
    return data.files || [];
  }

  async copySpreadsheet(spreadsheetId: string, newName: string): Promise<{ id: string }> {
    return this.fetchWithAuth(`${DRIVE_BASE_URL}/${spreadsheetId}/copy`, {
      method: 'POST',
      body: JSON.stringify({ name: newName }),
    });
  }

  async getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetInfo> {
    return this.fetchWithAuth(`${SHEETS_BASE_URL}/${spreadsheetId}`);
  }

  async getValues(spreadsheetId: string, range: string): Promise<SheetData> {
    return this.fetchWithAuth(`${SHEETS_BASE_URL}/${spreadsheetId}/values/${range}`);
  }

  async batchUpdate(spreadsheetId: string, requests: any[]) {
    return this.fetchWithAuth(`${SHEETS_BASE_URL}/${spreadsheetId}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ requests }),
    });
  }

  static extractSpreadsheetId(url: string): string | null {
    if (!url) return null;
    const match = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    return match ? match[1] : (url.length > 20 ? url : null);
  }
}
