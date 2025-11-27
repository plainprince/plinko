// Game State
let userId = localStorage.getItem('plinko_user_id');
let balance = 0;
let currentSession = null;
let isPlaying = false;
let activeBalls = 0; // Track number of balls currently playing

// Canvas and rendering
const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

// UI Elements
const balanceDisplay = document.getElementById('balance');
const betInput = document.getElementById('bet-amount');
const heightInput = document.getElementById('height');
const dropBtn = document.getElementById('drop-btn');
const addBalanceBtn = document.getElementById('add-balance-btn');
const resultContainer = document.getElementById('result-container');

// Notification queue system
const MAX_VISIBLE_NOTIFICATIONS = 5; // Maximum number of notifications visible at once
const notificationQueue = []; // Queue for notifications that exceed the limit

// Game configuration
let currentHeight = 10;
let minHeight = 10;
let maxHeight = 20;
let multipliers = [];
let pins = [];
let buckets = [];
// Base sizes (will be scaled based on canvas size)
const BASE_PIN_RADIUS = 4;
const BASE_BALL_RADIUS = 8;
const BASE_BUCKET_HEIGHT = 60;
const BASE_FONT_SIZE = 12;
const ANIMATION_DURATION = 250; // ms per drop

// Scaled sizes (calculated based on canvas dimensions)
let PIN_RADIUS = BASE_PIN_RADIUS;
let BALL_RADIUS = BASE_BALL_RADIUS;
let BUCKET_HEIGHT = BASE_BUCKET_HEIGHT;
let FONT_SIZE = BASE_FONT_SIZE;

// Ball state - support multiple balls
let balls = [];

// Initialize
async function init() {
	// Fetch config first
	try {
		const configResponse = await fetch('/api/config');
		const configData = await configResponse.json();
		minHeight = configData.minHeight || 10;
		maxHeight = configData.maxHeight || 20;
		// Update HTML input attributes
		heightInput.min = minHeight;
		heightInput.max = maxHeight;
		// Set height input to minHeight if it's below
		if (parseInt(heightInput.value) < minHeight) {
			heightInput.value = minHeight;
			currentHeight = minHeight;
		}
		// Clamp height input to maxHeight if it's above
		if (parseInt(heightInput.value) > maxHeight) {
			heightInput.value = maxHeight;
			currentHeight = maxHeight;
		}
	} catch (error) {
		console.error('Failed to fetch config:', error);
	}

	if (!userId) {
		const response = await fetch('/api/balance');
		const data = await response.json();
		userId = data.userId;
		localStorage.setItem('plinko_user_id', userId);
		balance = parseFloat(data.balance) || 0;
	} else {
		await updateBalance();
	}

	updateBalanceDisplay();
	resizeCanvas();
	setupEventListeners();

	// Ensure heightInput has a valid value before setting up board
	const initialHeight = parseInt(heightInput.value) || minHeight || 10;
	heightInput.value = initialHeight;
	currentHeight = initialHeight;

	// Set up board layout first (pins and buckets)
	updateBoard(false); // Don't draw yet
}

// Fetch multipliers from backend
async function updateMultipliers() {
	// Ensure heightInput has a valid value
	const height = parseInt(heightInput.value) || currentHeight || minHeight || 10;
	if (!heightInput.value || parseInt(heightInput.value) !== height) {
		heightInput.value = height;
		currentHeight = height;
	}

	try {
		const response = await fetch(`/api/multipliers?height=${height}`);
		if (!response.ok) {
			throw new Error(`Failed to fetch multipliers: ${response.status}`);
		}
		const data = await response.json();
		if (!data.multipliers || !Array.isArray(data.multipliers)) {
			throw new Error('Invalid multipliers data received');
		}
		multipliers = data.multipliers;
		console.log('Loaded multipliers:', multipliers.length, 'for height', height);
		// Update min/max height from response if available
		if (data.minHeight !== undefined) {
			minHeight = data.minHeight;
			heightInput.min = minHeight;
		}
		if (data.maxHeight !== undefined) {
			maxHeight = data.maxHeight;
			heightInput.max = maxHeight;
		}
		drawBoard();
	} catch (error) {
		console.error('Failed to fetch multipliers:', error);
		// Still draw board even if multipliers failed (will show 0.0x)
		drawBoard();
	}
}

// Resize canvas
function resizeCanvas() {
	const container = canvas.parentElement;
	const containerWidth = container.clientWidth;
	const containerHeight = container.clientHeight;

	// Calculate available space (with padding)
	const padding = 40;
	const availableWidth = containerWidth - padding;
	const availableHeight = containerHeight - padding;

	// Calculate stretched pyramid max width: height * (2/3)
	// This creates a taller, narrower pyramid
	const stretchedMaxWidth = availableHeight * (2 / 3);

	// For wide screens (wider than 1200px), allow normal pyramid (wider aspect ratio)
	const isWideScreen = containerWidth > 1200;
	const targetMaxWidth = isWideScreen ? availableHeight * 1.2 : stretchedMaxWidth;

	// Calculate canvas dimensions
	// Start with available height, then calculate width based on aspect ratio
	let canvasHeight = availableHeight;
	let canvasWidth = Math.min(targetMaxWidth, availableWidth);

	// If the calculated width exceeds available width, scale down proportionally
	if (canvasWidth > availableWidth) {
		const scale = availableWidth / canvasWidth;
		canvasWidth = availableWidth;
		canvasHeight = canvasHeight * scale;
	}

	// Ensure canvas doesn't exceed available space in either dimension
	canvas.width = Math.floor(Math.min(canvasWidth, availableWidth));
	canvas.height = Math.floor(Math.min(canvasHeight, availableHeight));

	// Calculate scale factor based on canvas size (using a reference size of 800x600)
	const referenceWidth = 800;
	const referenceHeight = 600;
	const scaleX = canvas.width / referenceWidth;
	const scaleY = canvas.height / referenceHeight;
	const scale = Math.min(scaleX, scaleY); // Use smaller scale to ensure everything fits

	// Update scaled sizes
	PIN_RADIUS = Math.max(2, BASE_PIN_RADIUS * scale);
	BALL_RADIUS = Math.max(4, BASE_BALL_RADIUS * scale);
	BUCKET_HEIGHT = Math.max(30, BASE_BUCKET_HEIGHT * scale);
	FONT_SIZE = Math.max(8, BASE_FONT_SIZE * scale);

	updateBoard();
}

// Setup event listeners
function setupEventListeners() {
	window.addEventListener('resize', resizeCanvas);

	// Bet controls
	document.querySelector('[data-action="decrease-bet"]').addEventListener('click', () => {
		betInput.value = Math.max(1, parseInt(betInput.value) - 1);
	});

	document.querySelector('[data-action="increase-bet"]').addEventListener('click', () => {
		betInput.value = parseInt(betInput.value) + 1;
	});

	// Height controls
	document.querySelector('[data-action="decrease-height"]').addEventListener('click', async () => {
		if (activeBalls > 0) return; // Don't allow changes during game
		heightInput.value = Math.max(minHeight, parseInt(heightInput.value) - 1);
		currentHeight = parseInt(heightInput.value);
		updateBoard();
		await updateMultipliers();
	});

	document.querySelector('[data-action="increase-height"]').addEventListener('click', async () => {
		if (activeBalls > 0) return; // Don't allow changes during game
		heightInput.value = Math.min(maxHeight, parseInt(heightInput.value) + 1);
		currentHeight = parseInt(heightInput.value);
		updateBoard();
		await updateMultipliers();
	});

	heightInput.addEventListener('change', async () => {
		if (activeBalls > 0) {
			// Revert to current height if game is active
			heightInput.value = currentHeight;
			return;
		}
		const value = Math.max(minHeight, Math.min(maxHeight, parseInt(heightInput.value) || minHeight));
		heightInput.value = value;
		currentHeight = value;
		updateBoard();
		await updateMultipliers();
	});

	// Also handle Enter key press on height input
	heightInput.addEventListener('keypress', async (e) => {
		if (e.key === ' ') {
			if (activeBalls > 0) {
				heightInput.value = currentHeight;
				return;
			}
			const value = Math.max(minHeight, Math.min(maxHeight, parseInt(heightInput.value) || minHeight));
			heightInput.value = value;
			currentHeight = value;
			updateBoard();
			await updateMultipliers();
			heightInput.blur(); // Remove focus after Enter
		}
	});

	// Drop button
	dropBtn.addEventListener('click', startGame);

	// Add balance button
	addBalanceBtn.addEventListener('click', addBalance);

	// Space bar hotkey to drop ball
	document.addEventListener('keydown', (e) => {
		if (e.code === 'Space' || e.key === ' ') {
			// Prevent default space bar behavior (scrolling)
			e.preventDefault();
			// Only trigger if not typing in an input field
			if (document.activeElement.tagName !== 'INPUT') {
				startGame();
			}
		}
	});
}

// Update balance from server
async function updateBalance() {
	try {
		const response = await fetch(`/api/balance?userId=${userId}`);
		const data = await response.json();
		balance = parseFloat(data.balance) || 0;
		updateBalanceDisplay();
	} catch (error) {
		console.error('Failed to fetch balance:', error);
	}
}

// Update balance display
function updateBalanceDisplay() {
	const balanceNum = parseFloat(balance) || 0;
	balanceDisplay.textContent = balanceNum.toFixed(2);
}

// Add balance
async function addBalance() {
	try {
		const response = await fetch('/api/add-balance', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ userId })
		});

		const data = await response.json();
		balance = parseFloat(data.balance) || 0;
		updateBalanceDisplay();
	} catch (error) {
		console.error('Failed to add balance:', error);
	}
}

// Calculate board layout
function updateBoard(shouldDraw = true) {
	currentHeight = parseInt(heightInput.value) || currentHeight || 10;
	pins = [];
	buckets = [];

	const rows = currentHeight;
	const horizontalSpacing = Math.min(50, canvas.width / (rows + 2));

	// Stretch pyramid vertically - use much more of available space
	// Scale padding based on canvas size
	const topPadding = 60 * (canvas.height / 600);
	const bottomPadding = 140 * (canvas.height / 600);
	const availableHeight = canvas.height - topPadding - bottomPadding;
	const verticalSpacing = availableHeight / (rows + 1);

	const startY = topPadding;
	const centerX = canvas.width / 2;

	// Create pins
	for (let row = 0; row < rows; row++) {
		const pinsInRow = row + 1;
		const rowWidth = pinsInRow * horizontalSpacing;
		const startX = centerX - rowWidth / 2 + horizontalSpacing / 2;

		for (let col = 0; col < pinsInRow; col++) {
			pins.push({
				x: startX + col * horizontalSpacing,
				y: startY + row * verticalSpacing,
				row,
				col
			});
		}
	}

	// Create buckets
	const numBuckets = rows + 1;
	const bucketWidth = horizontalSpacing;
	const bucketSpacing = 40 * (canvas.height / 600); // Scale spacing
	const bucketsY = startY + rows * verticalSpacing + bucketSpacing;
	const bucketsStartX = centerX - (numBuckets * bucketWidth) / 2;

	for (let i = 0; i < numBuckets; i++) {
		buckets.push({
			x: bucketsStartX + i * bucketWidth,
			y: bucketsY,
			width: bucketWidth,
			height: BUCKET_HEIGHT,
			index: i
		});
	}

	if (shouldDraw) {
		drawBoard();
	}
}

// Draw the board
function drawBoard() {
	ctx.clearRect(0, 0, canvas.width, canvas.height);

	// Draw pins
	ctx.fillStyle = '#fff';
	ctx.strokeStyle = '#fff';

	for (const pin of pins) {
		ctx.beginPath();
		ctx.arc(pin.x, pin.y, PIN_RADIUS, 0, Math.PI * 2);
		ctx.fill();
	}

	// Draw buckets
	ctx.strokeStyle = '#fff';
	ctx.lineWidth = Math.max(1, 2 * (Math.min(canvas.width / 800, canvas.height / 600)));
	ctx.font = `${FONT_SIZE}px monospace`;
	ctx.textAlign = 'center';

	for (let i = 0; i < buckets.length; i++) {
		const bucket = buckets[i];

		// Draw bucket outline
		ctx.strokeRect(bucket.x, bucket.y, bucket.width, bucket.height);

		// Draw multiplier text (rotated 90 degrees clockwise)
		const mult = multipliers[i] || 0;
		ctx.fillStyle = mult > 1 ? '#0f0' : mult === 1 ? '#fff' : '#f00';

		// Save context, rotate 90 degrees clockwise, draw text, restore
		ctx.save();
		ctx.translate(bucket.x + bucket.width / 2, bucket.y + bucket.height / 2);
		ctx.rotate(Math.PI / 2); // 90 degrees clockwise
		ctx.fillText(`${mult.toFixed(1)}x`, 0, 5);
		ctx.restore();
	}

	// Draw balls
	ctx.fillStyle = '#ff0000';
	for (const ball of balls) {
		if (ball.visible) {
			ctx.beginPath();
			ctx.arc(ball.x, ball.y, BALL_RADIUS, 0, Math.PI * 2);
			ctx.fill();
		}
	}
}

// Start game - can launch multiple balls
async function startGame() {
	const betAmount = parseInt(betInput.value);
	const height = parseInt(heightInput.value);

	if (betAmount < 1) {
		showErrorNotification('Bet amount must be at least $1');
		return;
	}

	const balanceNum = parseFloat(balance) || 0;
	if (betAmount > balanceNum) {
		showErrorNotification(`Insufficient balance. You have $${balanceNum.toFixed(2)}`);
		return;
	}

	// Set playing state and disable height control on first ball
	if (!isPlaying) {
		isPlaying = true;
		heightInput.disabled = true;
	}

	try {
		// Start game session
		const response = await fetch('/api/play', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ userId, betAmount, height })
		});

		const data = await response.json();

		if (!response.ok) {
			throw new Error(data.error || 'Failed to start game');
		}

		const sessionId = data.sessionId;
		multipliers = data.multipliers;
		balance = parseFloat(data.newBalance) || 0;
		updateBalanceDisplay();
		updateBoard();

		// Start dropping the ball (don't await - allows multiple drops)
		dropBall(sessionId, betAmount);

	} catch (error) {
		console.error('Game error:', error);
		// Error notification already shown above, just reset state if needed
		// Reset playing state if error occurs
		if (activeBalls === 0) {
			isPlaying = false;
			heightInput.disabled = false;
		}
	}
}

// Drop ball animation
async function dropBall(sessionId, betAmount) {
	const height = parseInt(heightInput.value);
	let position = 0; // Tracks how many times we went right

	// Create a new ball
	// Create a new ball (scaled starting position)
	const startY = 30 * (canvas.height / 600);
	const ball = {
		x: canvas.width / 2,
		y: startY,
		visible: true,
		sessionId,
		betAmount
	};

	balls.push(ball);
	activeBalls++;
	drawBoard();

	// Perform drops
	for (let drop = 0; drop < height; drop++) {
		// Find current pin
		const currentRow = drop;
		const currentCol = position;

		// Find the pin position
		const pin = pins.find(p => p.row === currentRow && p.col === currentCol);

		if (pin) {
			// First, animate ball falling TO the current pin (from above)
			if (drop === 0) {
				// For first drop, ball needs to fall to first pin
				await animateBallTo(ball, pin.x, pin.y - BALL_RADIUS - PIN_RADIUS);
			}

			// NOW get direction from backend
			const response = await fetch(`/api/drop/${sessionId}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' }
			});

			const data = await response.json();
			const direction = data.direction; // 1 = left, 2 = right

			// Determine next position based on direction
			if (direction === 2) {
				position++;
			}

			// Calculate next pin or bucket position
			let nextX, nextY;

			if (drop < height - 1) {
				// Next pin
				const nextPin = pins.find(p => p.row === currentRow + 1 && p.col === position);
				if (nextPin) {
					nextX = nextPin.x;
					nextY = nextPin.y - BALL_RADIUS - PIN_RADIUS; // Bottom of ball touches top of pin
				}
			} else {
				// Final bucket
				const bucket = buckets[position];
				nextX = bucket.x + bucket.width / 2;
				nextY = bucket.y + bucket.height / 2;
			}

			// Animate bounce ABOVE the pin to next position
			if (nextX !== undefined && nextY !== undefined) {
				await animateBallBounce(ball, pin.x, pin.y, nextX, nextY, direction);
			}
		}
	}

	// Get final result
	const resultResponse = await fetch(`/api/result/${sessionId}`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' }
	});

	const result = await resultResponse.json();

	// Update balance
	balance = parseFloat(result.newBalance) || 0;
	updateBalanceDisplay();

	// Show result with bet amount
	showResult({ ...result, betAmount: ball.betAmount });

	// Hide ball after a delay
	setTimeout(() => {
		const ballIndex = balls.indexOf(ball);
		if (ballIndex > -1) {
			balls.splice(ballIndex, 1);
		}
		activeBalls--;
		drawBoard();

		// Re-enable height control when all balls are done
		if (activeBalls === 0) {
			isPlaying = false;
			heightInput.disabled = false;
		}
	}, 1000);
}

// Animate ball to a position (straight drop)
function animateBallTo(ball, targetX, targetY) {
	return new Promise(resolve => {
		const startTime = Date.now();
		const duration = ANIMATION_DURATION;
		const startX = ball.x;
		const startY = ball.y;

		function animate() {
			const elapsed = Date.now() - startTime;
			const progress = Math.min(elapsed / duration, 1);

			ball.x = startX + (targetX - startX) * progress;
			ball.y = startY + (targetY - startY) * progress;

			drawBoard();

			if (progress < 1) {
				requestAnimationFrame(animate);
			} else {
				resolve();
			}
		}

		animate();
	});
}

// Animate ball bounce ABOVE pin (curved path with arc)
function animateBallBounce(ball, pinX, pinY, targetX, targetY, direction) {
	return new Promise(resolve => {
		const startTime = Date.now();
		const duration = ANIMATION_DURATION;
		const startX = ball.x;
		const startY = ball.y;

		// Control point for bezier curve - creates arc ABOVE the pin
		// The ball bounces up over the pin before falling to next position
		// The ball's BOTTOM should touch the pin's TOP
		// Pin is drawn at (pinX, pinY) with PIN_RADIUS, so top of pin is at pinY - PIN_RADIUS
		// Ball's bottom is at ball.y + BALL_RADIUS, so ball.y should be pinY - PIN_RADIUS - BALL_RADIUS
		const controlX = pinX;
		const clearance = 15 * (Math.min(canvas.width / 800, canvas.height / 600)); // Scale clearance
		const controlY = pinY - PIN_RADIUS - BALL_RADIUS - clearance; // Extra clearance for bounce arc

		function animate() {
			const elapsed = Date.now() - startTime;
			const progress = Math.min(elapsed / duration, 1);

			// Quadratic bezier curve for smooth arc
			const t = progress;
			const oneMinusT = 1 - t;

			ball.x = oneMinusT * oneMinusT * startX +
				2 * oneMinusT * t * controlX +
				t * t * targetX;

			ball.y = oneMinusT * oneMinusT * startY +
				2 * oneMinusT * t * controlY +
				t * t * targetY;

			drawBoard();

			if (progress < 1) {
				requestAnimationFrame(animate);
			} else {
				resolve();
			}
		}

		animate();
	});
}

// Show error as a notification (with queue support)
function showErrorNotification(message) {
	const errorResult = {
		error: true,
		message: message,
		multiplier: 0,
		payout: 0
	};

	const currentVisibleCount = resultContainer.children.length;

	// If we're at the limit, add to queue instead
	if (currentVisibleCount >= MAX_VISIBLE_NOTIFICATIONS) {
		notificationQueue.push(errorResult);
		return;
	}

	// Otherwise, show immediately
	displayNotification(errorResult);
}

// Show result as a notification (with queue support)
function showResult(result) {
	const currentVisibleCount = resultContainer.children.length;

	// If we're at the limit, add to queue instead
	if (currentVisibleCount >= MAX_VISIBLE_NOTIFICATIONS) {
		notificationQueue.push(result);
		return;
	}

	// Otherwise, show immediately
	displayNotification(result);
}

// Display a notification (internal function)
function displayNotification(result) {
	// Create notification element
	const notification = document.createElement('div');
	notification.className = 'result-notification';

	// Check if this is an error notification
	if (result.error) {
		notification.innerHTML = `
      <div class="multiplier loss">Error</div>
      <div class="payout">${result.message}</div>
    `;
	} else {
		// Determine win/loss/neutral
		const profit = result.payout - result.betAmount;
		let multiplierClass = 'neutral';
		if (result.multiplier > 1) {
			multiplierClass = 'win';
		} else if (result.multiplier < 1) {
			multiplierClass = 'loss';
		}

		notification.innerHTML = `
      <div class="multiplier ${multiplierClass}">${result.multiplier.toFixed(1)}x</div>
      <div class="payout">$${result.payout.toFixed(2)}</div>
    `;
	}

	// Add to container
	resultContainer.appendChild(notification);

	// Auto-remove after animation completes (3 seconds total)
	setTimeout(() => {
		notification.remove();

		// Check if there are queued notifications to display
		if (notificationQueue.length > 0) {
			const nextResult = notificationQueue.shift(); // Remove from queue
			displayNotification(nextResult); // Display next queued notification
		}
	}, 3000);
}

// Start the app
document.addEventListener('DOMContentLoaded', init);
document.addEventListener('DOMContentLoaded', updateMultipliers);


