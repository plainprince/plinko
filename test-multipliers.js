// Test script to visualize multiplier generation
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load configuration
dotenv.config({ path: path.join(__dirname, 'config.env') });

// Configuration (loaded from config.env with defaults)
const EXPLOSION_THRESHOLD_RATIO = parseFloat(process.env.EXPLOSION_THRESHOLD_RATIO) || 0.2;
const EXPLOSION_EXPONENT = parseFloat(process.env.EXPLOSION_EXPONENT) || 6;
const MAX_MULTIPLIER = parseFloat(process.env.MAX_MULTIPLIER) || 1000;
const MULTIPLIER_SCALE_BASE = parseFloat(process.env.MULTIPLIER_SCALE_BASE) || 10;
const MULTIPLIER_SCALE_POWER = parseFloat(process.env.MULTIPLIER_SCALE_POWER) || 1.8;
const CENTER_MULTIPLIER_LOW = parseFloat(process.env.CENTER_MULTIPLIER_LOW) || 0.1;
const CENTER_MULTIPLIER_HIGH = parseFloat(process.env.CENTER_MULTIPLIER_HIGH) || 0.2;

function calculateMultipliers(height) {
  const numBuckets = height + 1;
  const multipliers = [];
  const center = height / 2;
  
  for (let i = 0; i < numBuckets; i++) {
    const distanceFromCenter = Math.abs(i - center);
    const distanceFromEdge = Math.min(i, numBuckets - 1 - i);
    
    // Corners are always 1000
    if (distanceFromEdge === 0) {
      multipliers.push(MAX_MULTIPLIER);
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
      
      // Calculate the range: from distanceFromEdge = 3 (closest to 10x) to centerDistanceFromEdge (at center)
      const minDistanceFromEdge = 3; // Start of decay zone (just after 10x zone)
      const maxDistanceFromEdge = centerDistanceFromEdge; // End of decay zone (at center)
      
      if (distanceFromEdge < minDistanceFromEdge || distanceFromEdge > maxDistanceFromEdge) {
        // Shouldn't happen, but use center multipliers as fallback
        multipliers.push(distanceFromCenter < center / 2 ? CENTER_MULTIPLIER_LOW : CENTER_MULTIPLIER_HIGH);
      } else {
        // Calculate progress: 1 = at 10x zone boundary (distanceFromEdge = 2), 0 = at center (distanceFromEdge = maxDistanceFromEdge)
        // We want to decay from 10 (at distanceFromEdge = 2) to CENTER_MULTIPLIER_HIGH (at center)
        const range = maxDistanceFromEdge - 2; // Range from 10x zone (distanceFromEdge = 2) to center
        if (range <= 0) {
          // No range, use center multipliers
          multipliers.push(distanceFromCenter < center / 2 ? CENTER_MULTIPLIER_LOW : CENTER_MULTIPLIER_HIGH);
        } else {
          const progress = (maxDistanceFromEdge - distanceFromEdge) / range; // Goes from 1 (at 10x zone) to 0 (at center)
        
          // Exponential growth from CENTER_MULTIPLIER_HIGH (at center, progress=0) to 10 (at decay start, progress=1)
          const growthFactor = Math.exp(EXPLOSION_EXPONENT * progress);
          const expMax = Math.exp(EXPLOSION_EXPONENT);
          const multiplier = CENTER_MULTIPLIER_HIGH + (10 - CENTER_MULTIPLIER_HIGH) * (growthFactor - 1) / (expMax - 1);
          
          // Round to 0.1 precision
          multipliers.push(Math.round(multiplier * 10) / 10);
        }
      }
    }
  }
  
  return multipliers;
}

// Test different heights
const testHeights = [10, 15, 20];

console.log('='.repeat(80));
console.log('Multiplier Test Results');
console.log('='.repeat(80));
console.log(`EXPLOSION_EXPONENT: ${EXPLOSION_EXPONENT}`);
console.log(`EXPLOSION_THRESHOLD_RATIO: ${EXPLOSION_THRESHOLD_RATIO}`);
console.log(`MAX_MULTIPLIER: ${MAX_MULTIPLIER}`);
console.log('='.repeat(80));

testHeights.forEach(height => {
  const multipliers = calculateMultipliers(height);
  console.log(`\nHeight: ${height} (${multipliers.length} buckets)`);
  console.log('-'.repeat(80));
  
  // Show multipliers from left edge to center, highlighting key values
  const center = Math.floor(multipliers.length / 2);
  for (let i = 0; i <= center; i++) {
    const mult = multipliers[i];
    const isEdge = i === 0;
    const is100 = Math.abs(mult - 100) < 0.1;
    const is10 = Math.abs(mult - 10) < 0.1;
    let marker = '';
    if (isEdge) marker = ' [EDGE]';
    else if (is100) marker = ' [100x]';
    else if (is10) marker = ' [10x]';
    
    const rightIdx = multipliers.length - 1 - i;
    const rightMult = multipliers[rightIdx];
    
    if (i === center && multipliers.length % 2 === 1) {
      // Center bucket (only shown once)
      console.log(`  Bucket ${i.toString().padStart(2)}: ${mult.toFixed(1).padStart(6)}x [CENTER]`);
    } else {
      console.log(`  Bucket ${i.toString().padStart(2)}: ${mult.toFixed(1).padStart(6)}x${marker}  |  Bucket ${rightIdx.toString().padStart(2)}: ${rightMult.toFixed(1).padStart(6)}x`);
    }
  }
  
  // Show edge multipliers specifically
  console.log(`\n  Edge multipliers: ${multipliers[0].toFixed(1)}x (left), ${multipliers[multipliers.length - 1].toFixed(1)}x (right)`);
  
  // Count multipliers at different thresholds
  const at1000 = multipliers.filter(m => m >= 999.9).length;
  const at100 = multipliers.filter(m => m >= 99.9 && m < 999.9).length;
  const at10 = multipliers.filter(m => m >= 9.9 && m < 99.9).length;
  const below10 = multipliers.filter(m => m < 9.9).length;
  
  console.log(`  Counts: ${at1000} at 1000x, ${at100} at 100x, ${at10} at 10x, ${below10} below 10x`);
  
  // Show the progression from 10x to center with debug info
  console.log(`  Progression from 10x to center:`);
  let found10 = false;
  for (let i = 0; i <= center; i++) {
    const mult = multipliers[i];
    const distanceFromEdge = Math.min(i, multipliers.length - 1 - i);
    if (Math.abs(mult - 10) < 0.1 && !found10) {
      found10 = true;
      console.log(`    Starting from bucket ${i} (10x, distanceFromEdge=${distanceFromEdge}):`);
    }
    if (found10 && mult < 10 && mult > 0.2) {
      console.log(`      Bucket ${i}: ${mult.toFixed(1)}x (distanceFromEdge=${distanceFromEdge})`);
    }
    if (found10 && mult <= 0.2) {
      console.log(`      Bucket ${i}: ${mult.toFixed(1)}x (center area)`);
      break;
    }
  }
});

