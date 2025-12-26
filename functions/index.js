const { onRequest } = require("firebase-functions/v2/https");
const functions = require("firebase-functions");
const logger = require("firebase-functions/logger");

const express = require("express");
const Razorpay = require("razorpay");
const cors = require("cors");
const crypto = require("crypto");

// Firebase
const { initializeApp } = require("firebase/app");
const {
  getFirestore,
  doc,
  updateDoc,
  serverTimestamp,
  Timestamp,
} = require("firebase/firestore");

// Express app
const app = express();

/* ================= CORS ================= */
app.use(cors({ origin: true }));
app.use(express.json());

/* ================= Razorpay ================= */
const razorpay = new Razorpay({
  key_id: functions.config().app.razorpay_key_id,
  key_secret: functions.config().app.razorpay_key_secret,
});

/* ================= Firebase Init ================= */
const firebaseConfig = {
  apiKey: functions.config().app.firebase_api_key,
  authDomain: functions.config().app.firebase_auth_domain,
  projectId: functions.config().app.firebase_project_id,
  storageBucket: functions.config().app.firebase_storage_bucket,
  messagingSenderId: functions.config().app.firebase_messaging_sender_id,
  appId: functions.config().app.firebase_app_id,
};

const firebaseApp = initializeApp(firebaseConfig);
const db = getFirestore(firebaseApp);

/* ================= ROUTES ================= */

// Health check
app.get("/", (req, res) => {
  res.json({ success: true, message: "Backend is running 🚀" });
});

// Create order
app.post("/create-order", async (req, res) => {
  try {
    const { amount } = req.body;

    const order = await razorpay.orders.create({
      amount: amount * 100,
      currency: "INR",
      receipt: "rcpt_" + Date.now(),
    });

    res.json(order);
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: "Order creation failed" });
  }
});

// Verify payment
app.post("/verify-payment", async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      uid,
    } = req.body;

    const expectedSignature = crypto
      .createHmac(
        "sha256",
        functions.config().app.razorpay_key_secret
      )
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (expectedSignature !== razorpay_signature) {
      return res.status(400).json({ success: false });
    }

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);

    await updateDoc(doc(db, "subscriptions", uid), {
      plan: "monthly",
      isPaid: true,
      status: "active",
      paidAt: serverTimestamp(),
      expiresAt: Timestamp.fromDate(expiresAt),
      lastUpdated: serverTimestamp(),
    });

    res.json({ success: true });
  } catch (err) {
    logger.error(err);
    res.status(500).json({ error: "Verification failed" });
  }
});

/* ================= EXPORT ================= */
exports.api = onRequest(app);
