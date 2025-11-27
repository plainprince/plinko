# Plinko Gambling Game

A physics-based Plinko gambling game with backend random number generation and rigged odds.

## Features

- Adjustable bet amounts (minimum $1)
- Variable board heights (3-20 rows)
- Backend-controlled random number generation
- Rigged system with center bias and edge exclusion
- Smooth ball animations with bezier curves
- Persistent balance using localStorage
- Minimalist black/white/red design

## Installation

```bash
npm install
```

## Configuration

The game can be configured via the `config.env` file. Copy `config.env.example` to `config.env` and adjust the values:

```bash
cp config.env.example config.env
```

### Configuration Options

- **CENTER_BIAS** (0.0-1.0): Probability that the ball goes towards center. Higher = more rigged (default: 0.55)
- **EDGE_EXCLUSION_THRESHOLD** (0.0-1.0): How aggressively to prevent reaching edges. Higher = more prevention (default: 0.95)
- **EXPLOSION_THRESHOLD_RATIO** (0.0-1.0): Ratio of buckets that explode exponentially. Lower = smaller explosion zone (default: 0.2)
- **EXPLOSION_EXPONENT**: Exponent for exponential growth. Higher = more aggressive growth (default: 6)
- **MAX_MULTIPLIER**: Maximum multiplier cap (default: 100)
- **MULTIPLIER_SCALE_BASE**: Base for height-based scaling (default: 10)
- **MULTIPLIER_SCALE_POWER**: Power for height-based scaling (default: 1.8)
- **CENTER_MULTIPLIER_LOW**: Low multiplier for center buckets (default: 0.1)
- **CENTER_MULTIPLIER_HIGH**: High multiplier for center buckets (default: 0.2)

## Running

```bash
npm start
```

The server will start on `http://localhost:3000`

## How to Play

1. Click the coin button (top-left) to add $100 to your balance
2. Set your bet amount using the +/- buttons
3. Set the board height (3-20 rows) using the +/- buttons
4. Click the red drop button to start the game
5. Watch the ball drop and bounce through the pins
6. Win or lose based on which bucket the ball lands in

## Multiplier System

- Higher heights = lower center multipliers, higher edge multipliers
- Height 3: center ~0.5x, edges ~2x
- Height 10: center ~0.2x, edges ~100x
- Height 20: center ~0.1x, edges ~100x

## Rigging System

The backend implements two rigging mechanisms (configurable via `config.env`):

1. **Edge Exclusion**: The extreme edge buckets are unreachable based on `EDGE_EXCLUSION_THRESHOLD`
2. **Center Bias**: Configurable probability (via `CENTER_BIAS`) to favor outcomes closer to center (lower multipliers)

This ensures the house edge while maintaining the appearance of randomness. Adjust these values in `config.env` to control how rigged the game is.

## API Endpoints

- `GET /api/balance?userId=<id>` - Get user balance
- `POST /api/add-balance` - Add $100 for testing
- `POST /api/play` - Start a new game
- `POST /api/drop/:sessionId` - Get next drop direction
- `POST /api/result/:sessionId` - Get final result

## Technical Details

- Backend: Express.js with Bun runtime
- Frontend: Vanilla JavaScript with Canvas API
- Session-based game state tracking prevents frontend manipulation
- All random numbers generated server-side
- Smooth 60fps animations using requestAnimationFrame

