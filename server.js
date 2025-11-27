import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { watchFile } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.join(__dirname, 'config.env');

// splitmix64: very fast 64-bit seeder
function splitmix64(state) {
  let z = (state + BigInt('0x9E3779B97F4A7C15')) & BigInt('0xFFFFFFFFFFFFFFFF');
  z = (z ^ (z >> BigInt(30))) * BigInt('0xBF58476D1CE4E5B9');
  z = z & BigInt('0xFFFFFFFFFFFFFFFF');
  z = (z ^ (z >> BigInt(27))) * BigInt('0x94D049BB133111EB');
  z = z & BigInt('0xFFFFFFFFFFFFFFFF');
  return z ^ (z >> BigInt(31));
}

// xoroshiro128+ PRNG state
class Xoroshiro128State {
  constructor(s0, s1) {
    this.s0 = s0;
    this.s1 = s1;
  }
}

// xoroshiro128+ next function
function xoroshiro128Next(state) {
  const MASK64 = BigInt('0xFFFFFFFFFFFFFFFF');
  let s0 = state.s0 & MASK64;
  let s1 = state.s1 & MASK64;
  
  // Calculate result (s0 + s1) mod 2^64
  const result = (s0 + s1) & MASK64;
  
  // Update state
  s1 ^= s0;
  
  // Rotate left 24: (s0 << 24) | (s0 >> 40)
  const s0_shl24 = (s0 << BigInt(24)) & MASK64;
  const s0_shr40 = s0 >> BigInt(40);
  state.s0 = (s0_shl24 | s0_shr40) ^ s1 ^ ((s1 << BigInt(16)) & MASK64);
  state.s0 &= MASK64;
  
  // Rotate left 37: (s1 << 37) | (s1 >> 27)
  const s1_shl37 = (s1 << BigInt(37)) & MASK64;
  const s1_shr27 = s1 >> BigInt(27);
  state.s1 = (s1_shl37 | s1_shr27) & MASK64;
  
  return result;
}

// Initialize xoroshiro128+ state from seed
function xoroshiro128Init(seed) {
  let s0 = BigInt(seed);
  let s1 = splitmix64(s0);
  s0 = splitmix64(s1);
  return new Xoroshiro128State(s0, s1);
}

// Optimized boolean random state
class RandBoolState {
  constructor() {
    const seed = BigInt(Date.now() ^ Math.floor(Math.random() * 0xFFFFFFFF));
    this.prng = xoroshiro128Init(seed);
    this.buf = BigInt(0);
    this.bitsLeft = 0;
  }
}

// Optimized boolean random generator
function randBool(state) {
  if (state.bitsLeft === 0) {
    state.buf = xoroshiro128Next(state.prng);
    state.bitsLeft = 64;
  }
  const bit = state.buf & BigInt(1);
  state.buf = state.buf >> BigInt(1);
  state.bitsLeft--;
  return Number(bit);
}

// Global boolean random state
const randBoolState = new RandBoolState();

// Fast random function that returns a number in [0, 1) - for non-boolean cases
function fastRandom() {
  const value = xoroshiro128Next(randBoolState.prng);
  // Convert to number in range [0, 1)
  const upperBits = Number(value >> BigInt(11)); // Upper 53 bits
  return upperBits / Number(BigInt(1) << BigInt(53));
}

// Function to load configuration
function loadConfig() {
  // Use override: true to ensure new values replace old ones
  dotenv.config({ path: configPath, override: true });
  console.log('Configuration reloaded from config.env');
}

// Load configuration initially
loadConfig();

// Watch config file for changes
watchFile(configPath, { interval: 1000 }, (curr, prev) => {
  if (curr.mtime !== prev.mtime) {
    loadConfig();
  }
});

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static('public'));

// In-memory storage
const userBalances = new Map();
const gameSessions = new Map();

// Function to get configuration values (reloads from env each time)
function getConfig() {
  return {
    CENTER_BIAS: parseFloat(process.env.CENTER_BIAS) || 0.55,
    EDGE_EXCLUSION_THRESHOLD: parseFloat(process.env.EDGE_EXCLUSION_THRESHOLD) || 0.95,
    EXPLOSION_THRESHOLD_RATIO: parseFloat(process.env.EXPLOSION_THRESHOLD_RATIO) || 0.2,
    EXPLOSION_EXPONENT: parseFloat(process.env.EXPLOSION_EXPONENT) || 6,
    MAX_MULTIPLIER: parseFloat(process.env.MAX_MULTIPLIER) || 1000,
    MULTIPLIER_SCALE_BASE: parseFloat(process.env.MULTIPLIER_SCALE_BASE) || 10,
    MULTIPLIER_SCALE_POWER: parseFloat(process.env.MULTIPLIER_SCALE_POWER) || 1.8,
    CENTER_MULTIPLIER_LOW: parseFloat(process.env.CENTER_MULTIPLIER_LOW) || 0.1,
    CENTER_MULTIPLIER_HIGH: parseFloat(process.env.CENTER_MULTIPLIER_HIGH) || 0.2,
    MIN_HEIGHT: parseInt(process.env.MIN_HEIGHT) || 10,
    MAX_HEIGHT: parseInt(process.env.MAX_HEIGHT) || 20
  };
}

// Calculate multipliers with proper exponential growth at edges
function calculateMultipliers(height) {
  const config = getConfig();
  const numBuckets = height + 1;
  const multipliers = [];
  const center = height / 2;
  
  for (let i = 0; i < numBuckets; i++) {
    const distanceFromCenter = Math.abs(i - center);
    const distanceFromEdge = Math.min(i, numBuckets - 1 - i);
    
    // Corners are always 1000
    if (distanceFromEdge === 0) {
      multipliers.push(config.MAX_MULTIPLIER);
    }
    // Second from edge (1 bucket away) is always 100
    else if (distanceFromEdge === 1) {
      multipliers.push(100);
    }
    // Third from edge (2 buckets away) is always 10
    else if (distanceFromEdge === 2) {
      multipliers.push(10);
    }
    // For buckets further in, exponentially grow from center (0.1/0.2) up to 10
    else {
      // The 10x zone is at distanceFromEdge = 2
      // We want exponential growth from center to the 10x zone
      // distanceFromEdge is currently >= 3, so we're between center and 10x zone
      
      // Find the center bucket's distance from edge
      const centerBucketIndex = Math.floor(numBuckets / 2);
      const centerDistanceFromEdge = Math.min(centerBucketIndex, numBuckets - 1 - centerBucketIndex);
      
      // Calculate the range: from distanceFromEdge = 3 (start decay, should be close to 10) to centerDistanceFromEdge (at center, should be 0.2)
      const minDistanceFromEdge = 3; // Start of decay zone (just after 10x zone)
      const maxDistanceFromEdge = centerDistanceFromEdge; // End of decay zone (at center)
      
      if (distanceFromEdge < minDistanceFromEdge || distanceFromEdge > maxDistanceFromEdge) {
        // Shouldn't happen, but use center multipliers as fallback
        multipliers.push(distanceFromCenter < center / 2 ? config.CENTER_MULTIPLIER_LOW : config.CENTER_MULTIPLIER_HIGH);
      } else {
        // Calculate progress: 1 = at 10x zone boundary (distanceFromEdge = 2), 0 = at center (distanceFromEdge = maxDistanceFromEdge)
        // We want to decay from 10 (at distanceFromEdge = 2) to CENTER_MULTIPLIER_HIGH (at center)
        const range = maxDistanceFromEdge - 2; // Range from 10x zone (distanceFromEdge = 2) to center
        if (range <= 0) {
          // No range, use center multipliers
          multipliers.push(distanceFromCenter < center / 2 ? config.CENTER_MULTIPLIER_LOW : config.CENTER_MULTIPLIER_HIGH);
        } else {
          const progress = (maxDistanceFromEdge - distanceFromEdge) / range; // Goes from 1 (at 10x zone) to 0 (at center)
        
          // Exponential growth from CENTER_MULTIPLIER_HIGH (at center, progress=0) to 10 (at decay start, progress=1)
          const growthFactor = Math.exp(config.EXPLOSION_EXPONENT * progress);
          const expMax = Math.exp(config.EXPLOSION_EXPONENT);
          const multiplier = config.CENTER_MULTIPLIER_HIGH + (10 - config.CENTER_MULTIPLIER_HIGH) * (growthFactor - 1) / (expMax - 1);
          
          // Round to 0.1 precision
          multipliers.push(Math.round(multiplier * 10) / 10);
        }
      }
    }
  }
  
  return multipliers;
}

// Rigged drop logic
function getDropDirection(currentPosition, height, dropCount) {
  const config = getConfig();
  const maxPosition = dropCount;
  const minPosition = 0;
  
  // Special case for first drop (dropCount = 0)
  if (dropCount === 0) {
    // 50/50 chance for first drop - use optimized boolean random
    return randBool(randBoolState) ? 2 : 1;
  }
  
  // Check if this is the final drop (next dropCount will equal height)
  const isFinalDrop = dropCount === height - 1;
  
  if (isFinalDrop) {
    // On the final drop, prevent reaching extreme corners (1000x multipliers)
    // Final positions: 0 = leftmost (1000x), height = rightmost (1000x)
    // We want to prevent these, but allow positions 1 (100x) and height-1 (100x)
    
    // Calculate what the next position would be if we go right
    const nextPositionIfRight = currentPosition + 1;
    
    // If we're at position 0, prevent going left (would stay at 0 = 1000x)
    if (currentPosition === 0) {
      return 2; // Force right to position 1 (100x)
    }
    
    // If going right would take us to position height (rightmost 1000x), prevent it
    if (nextPositionIfRight === height) {
      return 1; // Force left to avoid rightmost corner
    }
    
    // Otherwise, allow normal movement (can reach positions 1 through height-1)
    // Apply center bias for normal movement
    const centerPosition = maxPosition / 2;
    const leftGoesToCenter = currentPosition > centerPosition;
    const random = fastRandom();
    
    if (random < config.CENTER_BIAS) {
      return leftGoesToCenter ? 1 : 2;
    } else {
      return leftGoesToCenter ? 2 : 1;
    }
  }
  
  // For non-final drops, allow ball to reach any position (including outer rows)
  // Only apply center bias, no edge exclusion
  
  // Apply center bias
  const centerPosition = maxPosition / 2;
  const distanceFromCenter = Math.abs(currentPosition - centerPosition);
  
  // Determine which direction goes towards center
  const leftGoesToCenter = currentPosition > centerPosition;
  
  const random = fastRandom();
  
  // Apply bias towards center
  if (random < config.CENTER_BIAS) {
    return leftGoesToCenter ? 1 : 2;
  } else {
    return leftGoesToCenter ? 2 : 1;
  }
}

// API Endpoints

// Get or create user balance
app.get('/api/balance', (req, res) => {
  const userId = req.query.userId || uuidv4();
  
  if (!userBalances.has(userId)) {
    userBalances.set(userId, 0);
  }
  
  res.json({
    userId,
    balance: userBalances.get(userId)
  });
});

// Get multipliers for given height
app.get('/api/multipliers', (req, res) => {
  const config = getConfig();
  const height = parseInt(req.query.height) || config.MIN_HEIGHT;
  const multipliers = calculateMultipliers(height);
  
  res.json({
    multipliers,
    minHeight: config.MIN_HEIGHT,
    maxHeight: config.MAX_HEIGHT
  });
});

// Get game configuration
app.get('/api/config', (req, res) => {
  const config = getConfig();
  res.json({
    minHeight: config.MIN_HEIGHT,
    maxHeight: config.MAX_HEIGHT
  });
});

// Add balance (testing only - $100)
app.post('/api/add-balance', (req, res) => {
  const { userId } = req.body;
  
  if (!userId) {
    return res.status(400).json({ error: 'User ID required' });
  }
  
  const currentBalance = userBalances.get(userId) || 0;
  const newBalance = currentBalance + 100;
  userBalances.set(userId, newBalance);
  
  res.json({
    balance: newBalance,
    added: 100
  });
});

// Start a new game
app.post('/api/play', (req, res) => {
  const { userId, betAmount, height } = req.body;
  
  if (!userId || !betAmount || !height) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  
  const config = getConfig();
  if (height < config.MIN_HEIGHT || height > config.MAX_HEIGHT) {
    return res.status(400).json({ error: `Height must be between ${config.MIN_HEIGHT} and ${config.MAX_HEIGHT}` });
  }
  
  if (betAmount < 1) {
    return res.status(400).json({ error: 'Bet amount must be at least $1' });
  }
  
  const userBalance = userBalances.get(userId) || 0;
  
  if (userBalance < betAmount) {
    return res.status(400).json({ error: 'Insufficient balance' });
  }
  
  // Deduct bet from balance
  userBalances.set(userId, userBalance - betAmount);
  
  const sessionId = uuidv4();
  const multipliers = calculateMultipliers(height);
  
  gameSessions.set(sessionId, {
    userId,
    betAmount,
    height,
    position: 0,
    dropCount: 0,
    multipliers,
    completed: false
  });
  
  res.json({
    sessionId,
    multipliers,
    newBalance: userBalances.get(userId)
  });
});

// Get next drop direction
app.post('/api/drop/:sessionId', (req, res) => {
  const { sessionId } = req.params;
  const session = gameSessions.get(sessionId);
  
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }
  
  if (session.completed) {
    return res.status(400).json({ error: 'Game already completed' });
  }
  
  if (session.dropCount >= session.height) {
    return res.status(400).json({ error: 'All drops completed' });
  }
  
  // Pass current dropCount (before incrementing) to get direction for this drop
  // dropCount = 0 means we're about to do the first drop
  const direction = getDropDirection(session.position, session.height, session.dropCount);
  
  // Update position based on direction
  if (direction === 1) {
    // Left - position stays same or decreases (depending on interpretation)
    // In plinko, left means we end up in a position that's more to the left
    // Position represents how many "rights" we've taken
    // So left = don't increment position
  } else {
    // Right - position increases
    session.position++;
  }
  
  session.dropCount++;
  
  res.json({
    direction,
    dropCount: session.dropCount,
    currentPosition: session.position
  });
});

// Get final result
app.post('/api/result/:sessionId', (req, res) => {
  const { sessionId } = req.params;
  const session = gameSessions.get(sessionId);
  
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }
  
  if (session.completed) {
    return res.status(400).json({ error: 'Result already retrieved' });
  }
  
  if (session.dropCount !== session.height) {
    return res.status(400).json({ error: 'Game not completed yet' });
  }
  
  const finalPosition = session.position;
  const multiplier = session.multipliers[finalPosition];
  const payout = session.betAmount * multiplier;
  
  // Add payout to balance
  const currentBalance = userBalances.get(session.userId);
  userBalances.set(session.userId, currentBalance + payout);
  
  session.completed = true;
  
  // Clean up old session after a delay
  setTimeout(() => {
    gameSessions.delete(sessionId);
  }, 60000); // 1 minute
  
  res.json({
    finalPosition,
    multiplier,
    payout,
    newBalance: userBalances.get(session.userId),
    profit: payout - session.betAmount
  });
});

app.listen(PORT, () => {
  console.log(`Plinko server running on http://localhost:${PORT}`);
});

