
import { GoogleGenAI, Type } from "@google/genai";
import { SheetData } from "../types";

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

const SYSTEM_INSTRUCTION = `
You are a senior Google Sheets automation specialist. Your goal is to help users manage their spreadsheets via API requests.

CAPABILITIES:
1. Analysis: Answer questions about the provided data.
2. Manipulation: Formatting, cell updates, appending data.

RESPONSE FORMAT:
You MUST return a JSON object with:
- 'explanation': A summary of your actions or the answer to a question.
- 'requests': (Optional) An array of Google Sheets API 'BatchUpdate' request objects.
- 'summary': (Optional) A detailed analysis if requested.

CONSTRAINTS:
- Use the 'sheetId' provided (integer).
- Data ranges are 0-indexed. Row 0 is the header.
- For formatting, use 'userEnteredFormat'.
- For appending, use 'appendCells'.
- Be extremely precise with cell ranges.

Example for 'Bold headers':
{
  "explanation": "I've applied bold formatting to the header row.",
  "requests": [{
    "repeatCell": {
      "range": { "sheetId": 0, "startRowIndex": 0, "endRowIndex": 1 },
      "cell": { "userEnteredFormat": { "textFormat": { "bold": true } } },
      "fields": "userEnteredFormat.textFormat.bold"
    }
  }]
}
`;

export async function processSpreadsheetRequest(
  prompt: string,
  currentData: SheetData,
  sheetId: number,
  sheetTitle: string
) {
  const model = 'gemini-3-pro-preview';
  
  const contextPrompt = `
    ENVIRONMENT:
    - Sheet Title: ${sheetTitle}
    - Sheet ID: ${sheetId}
    - Data Range: ${currentData.range}
    - Current Data (first 20 rows): ${JSON.stringify(currentData.values.slice(0, 20))}

    USER TASK: ${prompt}
  `;

  const response = await ai.models.generateContent({
    model,
    contents: contextPrompt,
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          explanation: { type: Type.STRING },
          requests: { 
            type: Type.ARRAY,
            items: { 
              type: Type.OBJECT,
              properties: {
                updateCells: { type: Type.OBJECT, properties: { rows: { type: Type.ARRAY, items: { type: Type.OBJECT } }, fields: { type: Type.STRING } } },
                repeatCell: { type: Type.OBJECT, properties: { cell: { type: Type.OBJECT }, range: { type: Type.OBJECT }, fields: { type: Type.STRING } } },
                appendCells: { type: Type.OBJECT, properties: { sheetId: { type: Type.INTEGER }, rows: { type: Type.ARRAY, items: { type: Type.OBJECT } } } },
                deleteSheet: { type: Type.OBJECT, properties: { sheetId: { type: Type.INTEGER } } }
              }
            },
            description: "Google Sheets BatchUpdate Requests"
          },
          summary: { type: Type.STRING, description: "Markdown analysis of data" }
        },
        required: ["explanation"]
      }
    }
  });

  const text = response.text;
  if (!text) throw new Error("AI failed to provide a readable response.");
  
  return JSON.parse(text.trim());
}
