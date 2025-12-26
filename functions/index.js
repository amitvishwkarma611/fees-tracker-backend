const { onRequest } = require("firebase-functions/v2/https");
const functions = require("firebase-functions");
const logger = require("firebase-functions/logger");
const { defineString } = require("firebase-functions/params");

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
// Define parameters
const RAZORPAY_KEY_ID = defineString("RAZORPAY_KEY_ID");
const RAZORPAY_KEY_SECRET = defineString("RAZORPAY_KEY_SECRET");

const FIREBASE_API_KEY = defineString("FIREBASE_API_KEY");
const FIREBASE_AUTH_DOMAIN = defineString("FIREBASE_AUTH_DOMAIN");
const FIREBASE_PROJECT_ID = defineString("FIREBASE_PROJECT_ID");
const FIREBASE_STORAGE_BUCKET = defineString("FIREBASE_STORAGE_BUCKET");
const FIREBASE_MESSAGING_SENDER_ID = defineString("FIREBASE_MESSAGING_SENDER_ID");
const FIREBASE_APP_ID = defineString("FIREBASE_APP_ID");

// Initialize Razorpay
const razorpay = new Razorpay({
  key_id: RAZORPAY_KEY_ID.value(),
  key_secret: RAZORPAY_KEY_SECRET.value(),
});

/* ================= Firebase Init ================= */
const firebaseConfig = {
  apiKey: FIREBASE_API_KEY.value(),
  authDomain: FIREBASE_AUTH_DOMAIN.value(),
  projectId: FIREBASE_PROJECT_ID.value(),
  storageBucket: FIREBASE_STORAGE_BUCKET.value(),
  messagingSenderId: FIREBASE_MESSAGING_SENDER_ID.value(),
  appId: FIREBASE_APP_ID.value(),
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
        RAZORPAY_KEY_SECRET.value()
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
