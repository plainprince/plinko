import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ============================================================================
// CONFIGURATION CONSTANTS
// ============================================================================
const SERVER_URL = 'http://localhost:3000';
const STARTING_BALANCE = 100;
const MIN_BET_AMOUNT = 1;
const MAX_BET_AMOUNT = 20;
const MIN_BALANCE_THRESHOLD = 1;
const CSV_BATCH_SIZE = 1000;
const MAX_BETS_PER_GAME = 1000; // Safety limit to prevent infinite loops
const REQUEST_TIMEOUT = 5000; // 5 second timeout per request

// Simple random helpers
function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

// Small delay to avoid overwhelming server
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Fetch with error handling and timeout
async function fetchAPI(endpoint, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  
  try {
    const response = await fetch(`${SERVER_URL}${endpoint}`, {
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      ...options
    });
    clearTimeout(timeout);
    
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || `API error: ${response.status}`);
    }
    return data;
  } catch (error) {
    clearTimeout(timeout);
    if (error.name === 'AbortError') {
      throw new Error(`Request timeout after ${REQUEST_TIMEOUT}ms`);
    }
    throw error;
  }
}

// Play a single bet using the real server
async function playBet(userId, betAmount, height) {
  // Start game session
  const session = await fetchAPI('/api/play', {
    method: 'POST',
    body: JSON.stringify({ userId, betAmount, height })
  });

  // Perform all drops (with tiny delay to avoid overwhelming server)
  for (let i = 0; i < height; i++) {
    await fetchAPI(`/api/drop/${session.sessionId}`, { method: 'POST' });
    if (i < height - 1) await sleep(1); // 1ms delay between drops
  }

  // Get final result
  const result = await fetchAPI(`/api/result/${session.sessionId}`, { method: 'POST' });
  
  return {
    multiplier: result.multiplier,
    payout: result.payout,
    profit: result.profit,
    newBalance: result.newBalance
  };
}

// Main analysis function
async function runAnalysis(numGames = 100) {
  const csvPath = path.join(__dirname, 'analysis_results.csv');
  
  console.log(`Starting analysis of ${numGames} games using REAL server...`);
  console.log(`Server: ${SERVER_URL}`);

  // Get server config
  const config = await fetchAPI('/api/config');
  console.log(`Server config: MIN_HEIGHT=${config.minHeight}, MAX_HEIGHT=${config.maxHeight}`);

  let totalBets = 0;
  let totalProfit = 0;
  let totalPayout = 0;
  let totalBetAmount = 0;
  let bankruptGames = 0;

  // CSV buffer
  let csvBuffer = [];
  const fileExists = fs.existsSync(csvPath);
  
  if (!fileExists) {
    csvBuffer.push('game_id,bet_amount,height,multiplier,payout,profit,balance_before,balance_after\n');
  }

  const startTime = Date.now();

  for (let gameId = 0; gameId < numGames; gameId++) {
    // Random settings for each game session
    const betAmount = randomInt(MIN_BET_AMOUNT, MAX_BET_AMOUNT);
    const height = randomInt(config.minHeight, config.maxHeight);

    // Create a new user for this game
    const balanceData = await fetchAPI('/api/balance');
    const userId = balanceData.userId;
    
    // Add starting balance
    await fetchAPI('/api/add-balance', {
      method: 'POST',
      body: JSON.stringify({ userId })
    });
    
    let balance = STARTING_BALANCE;
    let betsInThisGame = 0;

    // Play until bankrupt (with safety limit)
    while (balance >= MIN_BALANCE_THRESHOLD && balance >= betAmount && betsInThisGame < MAX_BETS_PER_GAME) {
      const balanceBefore = balance;
      
      try {
        const result = await playBet(userId, betAmount, height);
        balance = result.newBalance;
        
        totalBets++;
        betsInThisGame++;
        totalProfit += result.profit;
        totalPayout += result.payout;
        totalBetAmount += betAmount;

        // Add to CSV buffer
        csvBuffer.push(`${gameId},${betAmount},${height},${result.multiplier.toFixed(1)},${result.payout.toFixed(2)},${result.profit.toFixed(2)},${balanceBefore.toFixed(2)},${balance.toFixed(2)}\n`);

        // Write batch when buffer is full
        if (csvBuffer.length >= CSV_BATCH_SIZE) {
          fs.appendFileSync(csvPath, csvBuffer.join(''), 'utf8');
          csvBuffer = [];
        }
      } catch (error) {
        console.error(`Error in game ${gameId}, bet ${betsInThisGame}:`, error.message);
        break;
      }
    }
    
    if (betsInThisGame >= MAX_BETS_PER_GAME) {
      console.warn(`Game ${gameId} hit bet limit (${MAX_BETS_PER_GAME} bets)`);
    }

    if (balance < MIN_BALANCE_THRESHOLD) {
      bankruptGames++;
    }

    if ((gameId + 1) % 10 === 0) {
      const elapsed = (Date.now() - startTime) / 1000;
      const rate = (gameId + 1) / elapsed;
      console.log(`Progress: ${gameId + 1}/${numGames} games (${rate.toFixed(2)} games/sec)`);
    }
  }

  // Write remaining CSV buffer
  if (csvBuffer.length > 0) {
    fs.appendFileSync(csvPath, csvBuffer.join(''), 'utf8');
  }

  // Calculate statistics
  const avgProfitPerBet = totalProfit / totalBets;
  const avgPayoutPerBet = totalPayout / totalBets;
  const avgBetAmount = totalBetAmount / totalBets;
  const houseEdge = (totalBetAmount - totalPayout) / totalBetAmount * 100;
  const roi = (totalProfit / totalBetAmount) * 100;

  console.log('\n=== ANALYSIS RESULTS ===');
  console.log(`Total games simulated: ${numGames}`);
  console.log(`Total bets placed: ${totalBets}`);
  console.log(`Games that went bankrupt: ${bankruptGames}`);
  console.log(`\nFinancial Summary:`);
  console.log(`  Total bet amount: $${totalBetAmount.toFixed(2)}`);
  console.log(`  Total payout: $${totalPayout.toFixed(2)}`);
  console.log(`  Total profit (for house): $${(totalBetAmount - totalPayout).toFixed(2)}`);
  console.log(`  Average profit per bet: $${avgProfitPerBet.toFixed(2)}`);
  console.log(`  Average payout per bet: $${avgPayoutPerBet.toFixed(2)}`);
  console.log(`  Average bet amount: $${avgBetAmount.toFixed(2)}`);
  console.log(`  House edge: ${houseEdge.toFixed(2)}%`);
  console.log(`  ROI (for house): ${roi.toFixed(2)}%`);
  console.log(`\nResults saved to: ${csvPath}`);

  return {
    totalGames: numGames,
    totalBets,
    bankruptGames,
    totalBetAmount,
    totalPayout,
    totalProfit,
    avgProfitPerBet,
    avgPayoutPerBet,
    avgBetAmount,
    houseEdge,
    roi
  };
}

// Run analysis
const numGames = process.argv[2] ? parseInt(process.argv[2]) : 100;
runAnalysis(numGames).catch(err => {
  console.error('Analysis failed:', err);
  process.exit(1);
});
