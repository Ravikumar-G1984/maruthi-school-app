const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, "data.json");

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function readData() {
  if (!fs.existsSync(DATA_FILE)) {
    const initial = {
      school: "Sri Maruthi Pre Primary School, Mariyammanahalli",
      notices: [
        "Admissions open for Pre-Primary batch.",
        "Live Cloud Sync connected."
      ],
      admissions: []
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

app.get("/api/sync-status", (req, res) => {
  const db = readData();
  res.json({
    status: "online",
    school: db.school,
    noticesCount: db.notices.length,
    admissionsCount: db.admissions.length,
    timestamp: new Date().toISOString()
  });
});

app.get("/api/notices", (req, res) => {
  const db = readData();
  res.json({ notices: db.notices });
});

app.post("/api/admissions", (req, res) => {
  const { studentName, parentPhone, classApplying } = req.body;
  if (!studentName || !parentPhone) {
    return res.status(400).json({ error: "Student name and phone are required." });
  }

  const db = readData();
  const entry = {
    id: Date.now(),
    studentName,
    parentPhone,
    classApplying: classApplying || "Pre-Primary",
    createdAt: new Date().toISOString()
  };

  db.admissions.push(entry);
  writeData(db);

  res.status(201).json({ message: "Saved to backend", entry });
});

app.get("/api/admissions", (req, res) => {
  const db = readData();
  res.json({ admissions: db.admissions });
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
