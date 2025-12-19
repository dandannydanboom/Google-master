
export interface SheetData {
  range: string;
  majorDimension: string;
  values: string[][];
}

export interface SpreadsheetFile {
  id: string;
  name: string;
  modifiedTime: string;
}

export interface SpreadsheetInfo {
  spreadsheetId: string;
  properties: {
    title: string;
  };
  sheets: Array<{
    properties: {
      sheetId: number;
      title: string;
      gridProperties: {
        rowCount: number;
        columnCount: number;
      };
    };
  }>;
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  status?: 'loading' | 'success' | 'error';
  pendingRequests?: any[];
}

export enum AIStep {
  IDLE = 'IDLE',
  THINKING = 'THINKING',
  READING_SHEET = 'READING_SHEET',
  PLANNING_EDITS = 'PLANNING_EDITS',
  APPLYING_EDITS = 'APPLYING_EDITS'
}
