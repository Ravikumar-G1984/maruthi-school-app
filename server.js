const express = require('express');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

// Google Apps Script Web App URL (ERP_Store Sheet ಗೆ ಬ್ಯಾಕಪ್ ಕಳುಹಿಸಲು)
const APPS_SCRIPT_URL = process.env.APPS_SCRIPT_URL || '';

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// ಇನ್-ಮೆಮೊರಿ / ಸ್ಥಳೀಯ ಡೇಟಾ ಸ್ಟೇಟ್ (ಅಗತ್ಯವಿದ್ದರೆ ಫೈಲ್ ಅಥವಾ DB ಗೆ ವಿಸ್ತರಿಸಬಹುದು)
let state = {
  payload: null,
  updatedAt: null,
  source: 'initial'
};

/**
 * Payload ಮಾನ್ಯವಾಗಿದೆಯೇ (valid) ಮತ್ತು ಖಾಲಿ ಇಲ್ಲವೇ ಎಂಬುದನ್ನು ಪರಿಶೀಲಿಸುವ ಫಂಕ್ಷನ್
 * ಖಾಲಿ object {}, null, array ಅಥವಾ ಖಾಲಿ/ತಪ್ಪಾದ ರಚನೆ ಬಂದರೆ false ಹಿಂತಿರುಗಿಸುತ್ತದೆ
 */
function isValidPayload(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return false;
  }

  // ಕನಿಷ್ಠ ಒಂದು ಕೀ (key) ಮತ್ತು ಅರ್ಥಪೂರ್ಣ ಡೇಟಾ ಇರಬೇಕು
  const keys = Object.keys(data);
  if (keys.length === 0) {
    return false;
  }

  // ಎಲ್ಲಾ ಮೌಲ್ಯಗಳು ಖಾಲಿ (null, undefined, ಖಾಲಿ string, ಅಥವಾ ಖಾಲಿ array/object) ಆಗಿದ್ದರೆ ತಿರಸ್ಕರಿಸಿ
  const hasMeaningfulValue = keys.some((key) => {
    const val = data[key];
    if (val === null || val === undefined) return false;
    if (typeof val === 'string') return val.trim().length > 0;
    if (Array.isArray(val)) return val.length > 0;
    if (typeof val === 'object') return Object.keys(val).length > 0;
    return true;
  });

  return hasMeaningfulValue;
}

/**
 * Google Sheet (ERP_Store) ಗೆ ಬ್ಯಾಕಪ್ ಡೇಟಾ ಕಳುಹಿಸುವ ಫಂಕ್ಷನ್
 * ಬ್ಯಾಕಪ್ ವಿಫಲವಾದರೂ ಮುಖ್ಯ sync ಪ್ರಕ್ರಿಯೆಗೆ ತೊಂದರೆಯಾಗದಂತೆ safe ಆಗಿ ಇರಿಸಲಾಗಿದೆ
 */
async function backupToGoogleSheet(payload, updatedAt) {
  if (!APPS_SCRIPT_URL) {
    return { skipped: true, reason: 'APPS_SCRIPT_URL is not configured' };
  }

  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheetName: 'ERP_Store',
        action: 'backup',
        updatedAt,
        payload
      })
    });

    if (!response.ok) {
      throw new Error(`Apps Script HTTP ${response.status}`);
    }

    const result = await response.text();
    return { ok: true, result };
  } catch (err) {
    console.error('Google Sheet backup error:', err.message);
    return { ok: false, error: err.message };
  }
}

/**
 * GET /api/sync
 * ಬ್ರೌಸರ್ ಹಿಸ್ಟರಿ ಕ್ಲಿಯರ್ ಮಾಡಿದಾಗ ಅಥವಾ ಪುಟ ಲೋಡ್ ಆದಾಗ ಸರ್ವರ್‌ನಿಂದ ಡೇಟಾ ಎಳೆಯಲು
 */
app.get('/api/sync', async (req, res) => {
  try {
    // ಸರ್ವರ್‌ನಲ್ಲಿ ಈಗಾಗಲೇ payload ಇದ್ದರೆ ಅದನ್ನು ಕಳುಹಿಸಿ
    if (isValidPayload(state.payload)) {
      return res.status(200).json({
        ok: true,
        payload: state.payload,
        updatedAt: state.updatedAt,
        source: state.source
      });
    }

    // ಸರ್ವರ್ ಖಾಲಿಯಿದ್ದರೆ ಮತ್ತು Apps Script URL ಇದ್ದರೆ ERP_Store ನಿಂದ ಡೇಟಾ ಎಳೆಯಲು ಪ್ರಯತ್ನಿಸಿ
    if (APPS_SCRIPT_URL) {
      const sheetRes = await fetch(
        `${APPS_SCRIPT_URL}?sheetName=ERP_Store&action=latest`
      );
      if (sheetRes.ok) {
        const sheetData = await sheetRes.json();
        const recoveredPayload = sheetData?.payload || sheetData?.data || null;

        if (isValidPayload(recoveredPayload)) {
          state = {
            payload: recoveredPayload,
            updatedAt: sheetData.updatedAt || new Date().toISOString(),
            source: 'google_sheet'
          };

          return res.status(200).json({
            ok: true,
            payload: state.payload,
            updatedAt: state.updatedAt,
            source: state.source
          });
        }
      }
    }

    return res.status(200).json({
      ok: true,
      payload: null,
      updatedAt: state.updatedAt,
      message: 'No synced payload available yet'
    });
  } catch (err) {
    console.error('GET /api/sync error:', err.message);
    return res.status(500).json({
      ok: false,
      error: 'Failed to fetch sync data'
    });
  }
});

/**
 * POST /api/sync
 * ಹೊಸ ಡೇಟಾ ಸೇವ್ ಮಾಡಲು ಮತ್ತು Google Sheet ಗೆ ಬ್ಯಾಕಪ್ ಮಾಡಲು
 * ಖಾಲಿ ಅಥವಾ ತಪ್ಪಾದ payload ಬಂದರೆ ಹಳೆಯ existing.payload ಅಳಿಸಿಹೋಗದಂತೆ ತಡೆಯುತ್ತದೆ
 */
app.post('/api/sync', async (req, res) => {
  const incomingPayload =
    req.body && Object.prototype.hasOwnProperty.call(req.body, 'payload')
      ? req.body.payload
      : req.body;

  // 1. Payload ತಪಾಸಣೆ: ಖಾಲಿ ಅಥವಾ ತಪ್ಪಾಗಿದ್ದರೆ ಹಳೆಯ ಡೇಟಾ ಮುಟ್ಟದೆ ತಿರಸ್ಕರಿಸಿ
  if (!isValidPayload(incomingPayload)) {
    return res.status(400).json({
      ok: false,
      preservedExisting: true,
      error: 'Invalid or empty payload rejected. Existing payload was preserved.',
      payload: state.payload,
      updatedAt: state.updatedAt
    });
  }

  // 2. ಹಳೆಯ ಡೇಟಾ (existing.payload) ಜೊತೆ ಸುರಕ್ಷಿತವಾಗಿ merge ಮಾಡಿ ಸೇವ್ ಮಾಡಿ
  const existingPayload = isValidPayload(state.payload) ? state.payload : {};
  const mergedPayload = {
    ...existingPayload,
    ...incomingPayload
  };

  const now = new Date().toISOString();
  state = {
    payload: mergedPayload,
    updatedAt: now,
    source: 'client_sync'
  };

  // 3. Google Sheet (ERP_Store) ಗೆ ಬ್ಯಾಕಪ್ ಕಳುಹಿಸಿ
  const backupStatus = await backupToGoogleSheet(state.payload, state.updatedAt);

  return res.status(200).json({
    ok: true,
    message: 'Payload synced safely and backed up',
    updatedAt: state.updatedAt,
    payload: state.payload,
    backup: backupStatus
  });
});

// Health check route
app.get('/health', (req, res) => {
  res.status(200).json({ ok: true, status: 'running' });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
