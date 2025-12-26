require('dotenv').config();
const express = require('express');
const Razorpay = require('razorpay');
const cors = require('cors');

const app = express();

// Enable CORS for all localhost ports and handle preflight requests
app.options("*", (req, res) => {
  const origin = req.headers.origin;
  
  if (origin && origin.startsWith("http://localhost")) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  } else {
    res.setHeader("Access-Control-Allow-Origin", "*");
  }
  
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Credentials", "false");
  res.sendStatus(200);
});

app.use((req, res, next) => {
  const origin = req.headers.origin;

  if (origin && origin.startsWith("http://localhost")) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  }

  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Credentials", "false");

  if (req.method === "OPTIONS") {
    // Preflight request already handled by options("*") above
    return;
  }

  next();
});

// Parse JSON middleware
app.use(express.json());

// Initialize Razorpay instance
const functions = require("firebase-functions");

const razorpay = new Razorpay({
  key_id: functions.config().app.razorpay_key_id,
  key_secret: functions.config().app.razorpay_key_secret,
});


// POST /create-order endpoint
app.post('/create-order', async (req, res) => {
  try {
    const { amount } = req.body;
    
    // Convert amount to paise (₹499 → 49900 paise)
    const amountInPaise = Math.round(parseFloat(amount) * 100);
    
    // Create order options
    const options = {
      amount: amountInPaise, // Amount in paise
      currency: "INR",
      receipt: "rcpt_" + Date.now() // Generate unique receipt
    };
    
    // Create order using Razorpay SDK
    const order = await razorpay.orders.create(options);
    
    // Log order creation
    console.log("Order created: " + order.id);
    
    // Return full order object
    res.json(order);
  } catch (error) {
    console.error('Error creating order:', error);
    res.status(500).json({
      error: 'Failed to create order',
      message: error.message
    });
  }
});

// Import Firebase modules for database updates
const { initializeApp } = require('firebase/app');
const { getFirestore, doc, updateDoc, getDoc, serverTimestamp, Timestamp } = require('firebase/firestore');

// Initialize Firebase (using environment variables or default config)
const firebaseConfig = {
  apiKey: process.env.VITE_FIREBASE_API_KEY,
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.VITE_FIREBASE_APP_ID
};

const firebaseApp = initializeApp(firebaseConfig);
const db = getFirestore(firebaseApp);

// POST /verify-payment endpoint
app.post('/verify-payment', async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, uid } = req.body;

    // Verify the payment signature
    const crypto = require('crypto');
    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(razorpay_order_id + '|' + razorpay_payment_id)
      .digest('hex');

    if (expectedSignature !== razorpay_signature) {
      return res.status(400).json({ 
        success: false, 
        message: 'Invalid signature' 
      });
    }

    // Update user's subscription status to monthly PRO in Firestore
    if (uid) {
      try {
        const userSubscriptionRef = doc(db, `subscriptions/${uid}`);
        
        // First check if user already has an active paid subscription
        const subscriptionDoc = await getDoc(userSubscriptionRef);
        if (subscriptionDoc.exists()) {
          const currentData = subscriptionDoc.data();
          
          // If user already has an active paid subscription, don't update
          if (currentData.isPaid === true && currentData.expiresAt) {
            const expiresAtDate = currentData.expiresAt.toDate ? currentData.expiresAt.toDate() : new Date(currentData.expiresAt);
            const now = new Date();
            
            if (now <= expiresAtDate) {
              console.log('⚠️ User already has active paid subscription, skipping update:', uid);
              return res.json({ 
                success: false, 
                message: 'You already have an active subscription',
                payment_id: razorpay_payment_id 
              });
            }
          }
        }
        
        // Calculate expiresAt date: 30 days from now
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + 30);
        
        await updateDoc(userSubscriptionRef, {
          plan: 'monthly',
          isPaid: true,
          status: 'active',
          paidAt: serverTimestamp(),
          expiresAt: Timestamp.fromDate(expiresAt),
          lastUpdated: serverTimestamp()
        });
        
        console.log('✅ User subscription updated to monthly PRO:', uid);
        console.log('✅ Subscription expires at:', expiresAt);
      } catch (dbError) {
        console.error('❌ Error updating user subscription:', dbError);
        // Continue with response even if DB update fails
      }
    }

    console.log('✅ Payment verified:', razorpay_payment_id);
    res.json({ 
      success: true, 
      message: 'Payment verified successfully',
      payment_id: razorpay_payment_id 
    });
  } catch (error) {
    console.error('❌ Verification failed:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Payment verification failed',
      error: error.message 
    });
  }
});

// Health check endpoint
app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Razorpay Order Creation API is running',
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    success: false,
    message: 'Internal server error',
    error: err.message,
  });
});

// Handle 404 for undefined routes
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found',
  });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

module.exports = app;