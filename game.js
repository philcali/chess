const PIECES = { K:'♔',Q:'♕',R:'♖',B:'♗',N:'♘',P:'♙',k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟' };
const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

// ── State ──
const STATE = {
  board:null, turn:'w', castling:{K:true,Q:true,k:true,q:true}, enPassant:null,
  halfMove:0, fullMove:1, history:[], stateHistory:[], selected:null, legalMoves:[],
  flipped:false, lastMove:null, gameOver:false, gameResult:null, pendingPromotion:null,
  playerColor:'w', aiColor:'b', aiDepth:3, aiThinking:false,
};

// Difficulty selector
document.querySelectorAll('.diff-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    STATE.aiDepth = +btn.dataset.depth;
  });
});

// ── Board helpers ──
function fenToBoard(fen) {
  const rows = fen.split('/'), board = [];
  for (const row of rows) {
    let r = [];
    for (const ch of row) {
      if (/\d/.test(ch)) { for (let i = 0; i < +ch; i++) r.push(null); }
      else r.push(ch);
    }
    board.push(r);
  }
  return board;
}
function boardToFen(board) {
  let fen = '';
  for (const row of board) {
    let empty = 0;
    for (const ch of row) {
      if (ch === null) { empty++; }
      else { if (empty > 0) { fen += empty; empty = 0; } fen += ch; }
    }
    if (empty > 0) fen += empty;
    fen += '/';
  }
  return fen.slice(0, -1);
}
function inBounds(r,c) { return r>=0 && r<8 && c>=0 && c<8; }
function isColor(piece) { return piece ? (piece===piece.toUpperCase() ? 'w' : 'b') : null; }
function opponent(c) { return c==='w' ? 'b' : 'w'; }

// ── Attack detection ──
function findKing(board, color) {
  const king = color==='w' ? 'K' : 'k';
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) if (board[r][c]===king) return [r,c];
  return null;
}

function isAttackedBy(board, r, c, byColor) {
  const pawnDir = byColor==='w' ? 1 : -1;
  const pawn = byColor==='w' ? 'P' : 'p';
  for (const dc of [-1,1]) {
    const pr=r+pawnDir, pc=c+dc;
    if (inBounds(pr,pc) && board[pr][pc]===pawn) return true;
  }
  const knight = byColor==='w' ? 'N' : 'n';
  for (const [dr,dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
    const nr=r+dr, nc=c+dc;
    if (inBounds(nr,nc) && board[nr][nc]===knight) return true;
  }
  const king = byColor==='w' ? 'K' : 'k';
  for (let dr=-1;dr<=1;dr++) for (let dc=-1;dc<=1;dc++) {
    if (!dr&&!dc) continue;
    const kr=r+dr, kc=c+dc;
    if (inBounds(kr,kc) && board[kr][kc]===king) return true;
  }
  const rook = byColor==='w' ? 'R' : 'r';
  const bishop = byColor==='w' ? 'B' : 'b';
  const queen = byColor==='w' ? 'Q' : 'q';
  for (const [dr,dc] of [[0,1],[0,-1],[1,0],[-1,0]]) {
    for (let i=1;i<8;i++) {
      const nr=r+dr*i, nc=c+dc*i;
      if (!inBounds(nr,nc)) break;
      const p=board[nr][nc];
      if (p) { if (p===rook||p===queen) return true; break; }
    }
  }
  for (const [dr,dc] of [[1,1],[1,-1],[-1,1],[-1,-1]]) {
    for (let i=1;i<8;i++) {
      const nr=r+dr*i, nc=c+dc*i;
      if (!inBounds(nr,nc)) break;
      const p=board[nr][nc];
      if (p) { if (p===bishop||p===queen) return true; break; }
    }
  }
  return false;
}

function isInCheck(board, color) {
  const king = findKing(board, color);
  if (!king) return false;
  return isAttackedBy(board, king[0], king[1], opponent(color));
}

// ── Move generation ──
function pseudoMoves(board, r, c, castling, ep) {
  const piece = board[r][c];
  if (!piece) return [];
  const color = isColor(piece), type = piece.toUpperCase();
  const moves = [];
  const add = (tr,tc) => {
    if (!inBounds(tr,tc)) return false;
    const target = board[tr][tc];
    if (target && isColor(target)===color) return false;
    moves.push([tr,tc]);
    return !target;
  };
  if (type==='P') {
    const dir = color==='w' ? -1 : 1;
    const startRow = color==='w' ? 6 : 1;
    const promoRow = color==='w' ? 0 : 7;
    if (inBounds(r+dir,c) && !board[r+dir][c]) {
      if (r+dir===promoRow) { for (const p of ['Q','R','B','N']) moves.push([r+dir,c,p]); }
      else moves.push([r+dir,c]);
      if (r===startRow && !board[r+2*dir][c]) moves.push([r+2*dir,c]);
    }
    for (const dc of [-1,1]) {
      const tr=r+dir, tc=c+dc;
      if (!inBounds(tr,tc)) continue;
      const target = board[tr][tc];
      if (target && isColor(target)!==color) {
        if (tr===promoRow) { for (const p of ['Q','R','B','N']) moves.push([tr,tc,p]); }
        else moves.push([tr,tc]);
      }
      if (ep) { const [er,ec]=ep; if (tr===er && tc===ec) moves.push([tr,tc,null,true]); }
    }
  } else if (type==='N') {
    for (const [dr,dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) add(r+dr,c+dc);
  } else if (type==='K') {
    for (let dr=-1;dr<=1;dr++) for (let dc=-1;dc<=1;dc++) { if (!dr&&!dc) continue; add(r+dr,c+dc); }
    const row = color==='w' ? 7 : 0;
    if (r===row && c===4) {
      const kSide = color==='w' ? 'K' : 'k', qSide = color==='w' ? 'Q' : 'q';
      if (castling[kSide] && !board[row][5] && !board[row][6] && board[row][7] && board[row][7].toUpperCase()==='R' && isColor(board[row][7])===color) {
        if (!isAttackedBy(board,row,4,opponent(color)) && !isAttackedBy(board,row,5,opponent(color)) && !isAttackedBy(board,row,6,opponent(color))) moves.push([row,6]);
      }
      if (castling[qSide] && !board[row][3] && !board[row][2] && !board[row][1] && board[row][0] && board[row][0].toUpperCase()==='R' && isColor(board[row][0])===color) {
        if (!isAttackedBy(board,row,4,opponent(color)) && !isAttackedBy(board,row,3,opponent(color)) && !isAttackedBy(board,row,2,opponent(color))) moves.push([row,2]);
      }
    }
  } else {
    const dirs = type==='R' ? [[0,1],[0,-1],[1,0],[-1,0]] : type==='B' ? [[1,1],[1,-1],[-1,1],[-1,-1]] : [[0,1],[0,-1],[1,0],[-1,0],[1,1],[1,-1],[-1,1],[-1,-1]];
    for (const [dr,dc] of dirs) for (let i=1;i<8;i++) { if (!add(r+dr*i,c+dc*i)) break; }
  }
  return moves;
}

function legalMovesFor(board, r, c, castling, ep) {
  const piece = board[r][c];
  if (!piece) return [];
  const color = isColor(piece);
  return pseudoMoves(board, r, c, castling, ep).filter(([tr,tc,promo,isEp]) => {
    const nb = board.map(row=>[...row]);
    nb[tr][tc] = nb[r][c]; nb[r][c] = null;
    if (isEp) nb[r][tc] = null;
    return !isInCheck(nb, color);
  });
}

function allLegalMoves(color, board, castling, ep) {
  const moves = [];
  for (let r=0;r<8;r++) for (let c=0;c<8;c++)
    if (board[r][c] && isColor(board[r][c])===color)
      moves.push(...legalMovesFor(board, r, c, castling, ep));
  return moves;
}

// ── Evaluation (AI) ──
const PIECE_VALUES = { P:100, N:320, B:330, R:500, Q:900, K:20000 };

const PST = {
  P: [
    [ 0,  0,  0,  0,  0,  0,  0,  0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [ 5,  5, 10, 25, 25, 10,  5,  5],
    [ 0,  0,  0, 20, 20,  0,  0,  0],
    [ 5, -5,-10,  0,  0,-10, -5,  5],
    [ 5, 10, 10,-20,-20, 10, 10,  5],
    [ 0,  0,  0,  0,  0,  0,  0,  0]
  ],
  N: [
    [-50,-40,-30,-30,-30,-30,-40,-50],
    [-40,-20,  0,  0,  0,  0,-20,-40],
    [-30,  0, 10, 15, 15, 10,  0,-30],
    [-30,  5, 15, 20, 20, 15,  5,-30],
    [-30,  0, 15, 20, 20, 15,  0,-30],
    [-30,  5, 10, 15, 15, 10,  5,-30],
    [-40,-20,  0,  5,  5,  0,-20,-40],
    [-50,-40,-30,-30,-30,-30,-40,-50]
  ],
  B: [
    [-20,-10,-10,-10,-10,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0, 10, 10, 10, 10,  0,-10],
    [-10,  5,  5, 10, 10,  5,  5,-10],
    [-10,  0, 10, 10, 10, 10,  0,-10],
    [-10, 10, 10, 10, 10, 10, 10,-10],
    [-10,  5,  0,  0,  0,  0,  5,-10],
    [-20,-10,-10,-10,-10,-10,-10,-20]
  ],
  R: [
    [ 0,  0,  0,  0,  0,  0,  0,  0],
    [ 5, 10, 10, 10, 10, 10, 10,  5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [ 0,  0,  0,  5,  5,  0,  0,  0]
  ],
  Q: [
    [-20,-10,-10, -5, -5,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  5,  5,  5,  5,  0,-10],
    [ -5,  0,  5,  5,  5,  5,  0, -5],
    [  0,  0,  5,  5,  5,  5,  0, -5],
    [-10,  5,  5,  5,  5,  5,  0,-10],
    [-10,  0,  5,  0,  0,  0,  0,-10],
    [-20,-10,-10, -5, -5,-10,-10,-20]
  ],
  K: [
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-20,-30,-30,-40,-40,-30,-30,-20],
    [-10,-20,-20,-20,-20,-20,-20,-10],
    [ 20, 20,  0,  0,  0,  0, 20, 20],
    [ 20, 30, 10,  0,  0, 10, 30, 20]
  ],
  K_END: [
    [-50,-40,-30,-20,-20,-30,-40,-50],
    [-30,-20,-10,  0,  0,-10,-20,-30],
    [-30,-10, 20, 30, 30, 20,-10,-30],
    [-30,-10, 30, 40, 40, 30,-10,-30],
    [-30,-10, 30, 40, 40, 30,-10,-30],
    [-30,-10, 20, 30, 30, 20,-10,-30],
    [-30,-30,  0,  0,  0,  0,-30,-30],
    [-50,-30,-30,-30,-30,-30,-30,-50]
  ]
};

function evaluate(board) {
  let score = 0;
  let whiteMaterial = 0, blackMaterial = 0;
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    const p = board[r][c];
    if (p) {
      const type = p.toUpperCase();
      if (p === 'Q') { whiteMaterial += PIECE_VALUES.Q; blackMaterial += PIECE_VALUES.Q; }
      if (p === 'R') { whiteMaterial += PIECE_VALUES.R; blackMaterial += PIECE_VALUES.R; }
      if (p === 'B') { whiteMaterial += PIECE_VALUES.B; blackMaterial += PIECE_VALUES.B; }
      if (p === 'N') { whiteMaterial += PIECE_VALUES.N; blackMaterial += PIECE_VALUES.N; }
    }
  }
  const endgame = (whiteMaterial + blackMaterial - 40000) > 12000;

  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    const p = board[r][c];
    if (!p) continue;
    const type = p.toUpperCase();
    const val = PIECE_VALUES[type];
    const pst = endgame && type==='K' ? PST.K_END : PST[type];
    if (isColor(p)==='w') {
      score += val + pst[r][c];
    } else {
      score -= val + pst[7-r][c];
    }
  }
  return score;
}

// ── AI: Minimax with alpha-beta ──
function applyMove(board, fromR, fromC, toR, toC, promo, epCapture, castling) {
  const nb = board.map(row=>[...row]);
  let piece = nb[fromR][fromC];
  nb[toR][toC] = piece;
  nb[fromR][fromC] = null;
  const nc = {...castling};
  let newEp = null;
  if (epCapture) nb[fromR][toC] = null;
  if (piece.toUpperCase()==='K' && Math.abs(toC-fromC)===2) {
    const row = fromR;
    if (toC===6) { nb[row][5]=nb[row][7]; nb[row][7]=null; }
    if (toC===2) { nb[row][3]=nb[row][0]; nb[row][0]=null; }
  }
  if (promo) {
    const color = isColor(piece);
    nb[toR][toC] = color==='w' ? promo : promo.toLowerCase();
  }
  // Update castling rights
  if (piece==='K') { nc.K=false; nc.Q=false; }
  if (piece==='k') { nc.k=false; nc.q=false; }
  if (piece==='R' && fromR===7 && fromC===7) nc.K=false;
  if (piece==='R' && fromR===7 && fromC===0) nc.Q=false;
  if (piece==='r' && fromR===0 && fromC===7) nc.k=false;
  if (piece==='r' && fromR===0 && fromC===0) nc.q=false;
  if (toR===7 && toC===7) nc.K=false;
  if (toR===7 && toC===0) nc.Q=false;
  if (toR===0 && toC===7) nc.k=false;
  if (toR===0 && toC===0) nc.q=false;
  // En passant target
  if (piece.toUpperCase()==='P' && Math.abs(toR-fromR)===2) {
    newEp = [(fromR+toR)/2, fromC];
  }
  return { board: nb, castling: nc, enPassant: newEp };
}

function orderMoves(board, moves) {
  return moves.map(m => {
    let score = 0;
    const target = board[m[0]][m[1]];
    if (target) {
      const pv = PIECE_VALUES[target.toUpperCase()] || 0;
      const ppv = PIECE_VALUES[m[2] ? m[2] : 'P'] || 0;
      score += pv * 10 - ppv;
    }
    if (m[2]) score += 900; // promotion
    if (m[3]) score += 500; // en passant
    return { move: m, score };
  }).sort((a,b) => b.score - a.score).map(x => x.move);
}

// Need proper move generation for AI with from-squares
function getAllLegalMovesWithFrom(color, board, castling, ep) {
  const results = [];
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
    if (board[r][c] && isColor(board[r][c])===color) {
      const lm = legalMovesFor(board, r, c, castling, ep);
      for (const m of lm) results.push({ from:[r,c], to:[m[0],m[1]], promo:m[2], isEp:m[3] });
    }
  }
  return results;
}

function minimaxWithFrom(board, depth, alpha, beta, maximizing, castling, ep) {
  const color = maximizing ? 'w' : 'b';
  const moves = getAllLegalMovesWithFrom(color, board, castling, ep);

  if (moves.length === 0) {
    if (isInCheck(board, color)) return maximizing ? -99999 + (aiDepth - depth) : 99999 - (aiDepth - depth);
    return 0;
  }
  if (depth === 0) return evaluate(board);

  // Order moves: captures first (MVV-LVA), then promotions
  moves.sort((a,b) => {
    const sa = (board[a.to[0]][a.to[1]] ? PIECE_VALUES[board[a.to[0]][a.to[1]].toUpperCase()] : 0) * 10 - PIECE_VALUES[a.promo||'P'] * 5;
    const sb = (board[b.to[0]][b.to[1]] ? PIECE_VALUES[board[b.to[0]][b.to[1]].toUpperCase()] : 0) * 10 - PIECE_VALUES[b.promo||'P'] * 5;
    return sb - sa;
  });

  if (maximizing) {
    let maxEval = -Infinity;
    for (const m of moves) {
      const result = applyMove(board, m.from[0], m.from[1], m.to[0], m.to[1], m.promo, m.isEp, castling);
      const ev = minimaxWithFrom(result.board, depth-1, alpha, beta, false, result.castling, result.enPassant);
      maxEval = Math.max(maxEval, ev);
      alpha = Math.max(alpha, ev);
      if (beta <= alpha) break;
    }
    return maxEval;
  } else {
    let minEval = Infinity;
    for (const m of moves) {
      const result = applyMove(board, m.from[0], m.from[1], m.to[0], m.to[1], m.promo, m.isEp, castling);
      const ev = minimaxWithFrom(result.board, depth-1, alpha, beta, true, result.castling, result.enPassant);
      minEval = Math.min(minEval, ev);
      beta = Math.min(beta, ev);
      if (beta <= alpha) break;
    }
    return minEval;
  }
}

function quiesceWithFrom(board, alpha, beta, maximizing, castling, ep, depth) {
  const standPat = evaluate(board);
  if (depth === 0) return standPat;
  if (maximizing) {
    if (standPat >= beta) return beta;
    alpha = Math.max(alpha, standPat);
  } else {
    if (standPat <= alpha) return alpha;
    beta = Math.min(beta, standPat);
  }

  const color = maximizing ? 'w' : 'b';
  const captures = getAllLegalMovesWithFrom(color, board, castling, ep).filter(m => board[m.to[0]][m.to[1]] || m.isEp);
  captures.sort((a,b) => {
    const sa = PIECE_VALUES[board[a.to[0]][a.to[1]].toUpperCase()] || 0;
    const sb = PIECE_VALUES[board[b.to[0]][b.to[1]].toUpperCase()] || 0;
    return sb - sa;
  });

  if (maximizing) {
    for (const m of captures) {
      const result = applyMove(board, m.from[0], m.from[1], m.to[0], m.to[1], m.promo, m.isEp, castling);
      const ev = quiesceWithFrom(result.board, alpha, beta, false, result.castling, result.enPassant, depth-1);
      if (ev > alpha) alpha = ev;
      if (alpha >= beta) return beta;
    }
    return alpha;
  } else {
    for (const m of captures) {
      const result = applyMove(board, m.from[0], m.from[1], m.to[0], m.to[1], m.promo, m.isEp, castling);
      const ev = quiesceWithFrom(result.board, alpha, beta, true, result.castling, result.enPassant, depth-1);
      if (ev < beta) beta = ev;
      if (alpha >= beta) return alpha;
    }
    return beta;
  }
}

function aiMove() {
  if (STATE.gameOver || STATE.aiThinking) return;
  STATE.aiThinking = true;
  document.getElementById('thinking').classList.add('active');

  const color = STATE.aiColor;
  const maximizing = color === 'w';
  const moves = getAllLegalMovesWithFrom(color, STATE.board, STATE.castling, STATE.enPassant);

  if (moves.length === 0) { STATE.aiThinking = false; return; }

  const targetDepth = STATE.aiDepth;
  const timeLimit = 2000; // ms
  const maxNodes = 1000000;
  let startTime = performance.now();
  let bestMove = moves[0];
  let bestEval = maximizing ? -Infinity : Infinity;

  // Iterative deepening: go depth 1, 2, 3... stopping at targetDepth or time
  for (let d = 1; d <= targetDepth; d++) {
    let depthEval = maximizing ? -Infinity : Infinity;
    let depthBest = moves[0];
    let chunkIndex = 0;

    function searchChunk() {
      const chunkSize = 5000;
      const end = Math.min(chunkIndex + chunkSize, moves.length);

      for (; chunkIndex < end; chunkIndex++) {
        const m = moves[chunkIndex];
        const result = applyMove(STATE.board, m.from[0], m.from[1], m.to[0], m.to[1], m.promo, m.isEp, STATE.castling);
        const ev = minimaxWithFrom(result.board, d - 1, -Infinity, Infinity, !maximizing, result.castling, result.enPassant);
        if (maximizing ? ev > depthEval : ev < depthEval) {
          depthEval = ev;
          depthBest = m;
        }
      }
      chunkIndex = end;

      if (depthBest !== moves[0]) {
        bestMove = depthBest;
        bestEval = depthEval;
      }

      if (performance.now() - startTime > timeLimit || chunkIndex >= moves.length) {
        STATE.aiThinking = false;
        document.getElementById('thinking').classList.remove('active');
        if (bestMove) {
          STATE.selected = null;
          STATE.legalMoves = [];
          executeAIMove(bestMove);
        }
        return;
      }

      requestAnimationFrame(searchChunk);
    }

    requestAnimationFrame(searchChunk);
    return;
  }
}

function executeAIMove(move) {
  const piece = STATE.board[move.from[0]][move.from[1]];
  const color = isColor(piece);
  const captured = STATE.board[move.to[0]][move.to[1]];
  const type = piece.toUpperCase();

  STATE.stateHistory.push({
    board: boardToFen(STATE.board), turn: STATE.turn,
    castling: {...STATE.castling}, enPassant: STATE.enPassant,
    halfMove: STATE.halfMove, fullMove: STATE.fullMove, lastMove: STATE.lastMove,
  });

  const notation = toAlgebraic(move.from[0], move.from[1], move.to[0], move.to[1], piece, captured || move.isEp, null, STATE.castling, STATE.board);

  STATE.board[move.to[0]][move.to[1]] = piece;
  STATE.board[move.from[0]][move.from[1]] = null;

  if (move.isEp) STATE.board[move.from[0]][move.to[1]] = null;

  if (type === 'K' && Math.abs(move.to[1]-move.from[1])===2) {
    const row = move.from[0];
    if (move.to[1]===6) { STATE.board[row][5]=STATE.board[row][7]; STATE.board[row][7]=null; }
    if (move.to[1]===2) { STATE.board[row][3]=STATE.board[row][0]; STATE.board[row][0]=null; }
  }

  if (type==='K') {
    if (color==='w') { STATE.castling.K=false; STATE.castling.Q=false; }
    else { STATE.castling.k=false; STATE.castling.q=false; }
  }
  if (type==='R') {
    if (move.from[0]===7&&move.from[1]===7) STATE.castling.K=false;
    if (move.from[0]===7&&move.from[1]===0) STATE.castling.Q=false;
    if (move.from[0]===0&&move.from[1]===7) STATE.castling.k=false;
    if (move.from[0]===0&&move.from[1]===0) STATE.castling.q=false;
  }
  if (move.to[0]===7&&move.to[1]===7) STATE.castling.K=false;
  if (move.to[0]===7&&move.to[1]===0) STATE.castling.Q=false;
  if (move.to[0]===0&&move.to[1]===7) STATE.castling.k=false;
  if (move.to[0]===0&&move.to[1]===0) STATE.castling.q=false;

  STATE.enPassant = null;
  if (type==='P' && Math.abs(move.to[0]-move.from[0])===2) {
    STATE.enPassant = [(move.from[0]+move.to[0])/2, move.from[1]];
  }

  if (type==='P' || captured || move.isEp) STATE.halfMove = 0;
  else STATE.halfMove++;

  const promoRow = color==='w' ? 0 : 7;
  let finalNotation = notation;

  if (type==='P' && move.to[0]===promoRow) {
    const promo = move.promo || 'Q';
    STATE.board[move.to[0]][move.to[1]] = color==='w' ? promo : promo.toLowerCase();
    finalNotation = notation + '=' + promo.toUpperCase();
  }

  STATE.lastMove = { from: move.from, to: move.to };

  if (STATE.turn==='b') STATE.fullMove++;
  STATE.turn = opponent(STATE.turn);

  const allMoves = allLegalMoves(STATE.turn, STATE.board, STATE.castling, STATE.enPassant);
  if (allMoves.length === 0) {
    if (isInCheck(STATE.board, STATE.turn)) {
      finalNotation += '#';
      STATE.gameOver = true;
      STATE.gameResult = { winner: STATE.turn==='w'?'black':'white', reason: 'Checkmate' };
    } else {
      STATE.gameOver = true;
      STATE.gameResult = { reason: 'Stalemate' };
    }
  } else if (isInCheck(STATE.board, STATE.turn)) {
    finalNotation += '+';
  } else {
    const pieces = [];
    for (let r=0;r<8;r++) for (let c=0;c<8;c++) if (STATE.board[r][c]) pieces.push(STATE.board[r][c]);
    if (pieces.length===2) { STATE.gameOver=true; STATE.gameResult={reason:'Insufficient material'}; }
    else if (STATE.halfMove>=100) { STATE.gameOver=true; STATE.gameResult={reason:'50-move rule'}; }
  }

  STATE.history.push(finalNotation);
  render();

  if (!STATE.gameOver && STATE.turn === STATE.aiColor) {
    setTimeout(aiMove, 100);
  }
}

// ── Algebraic notation ──
function toAlgebraic(fromR, fromC, toR, toC, piece, capture, promo, castling, board) {
  const type = piece.toUpperCase();
  if (type==='K' && Math.abs(toC-fromC)===2) return toC>fromC ? 'O-O' : 'O-O-O';
  let notation = '';
  if (type!=='P') notation += type;
  if (type!=='P') {
    const color = isColor(piece);
    const sameType = [];
    for (let r=0;r<8;r++) for (let c=0;c<8;c++) {
      if (r===fromR&&c===fromC) continue;
      if (board[r][c]===piece) {
        const lm = legalMovesFor(board, r, c, castling, null);
        if (lm.some(([mr,mc])=>mr===toR&&mc===toC)) sameType.push([r,c]);
      }
    }
    if (sameType.length>0) {
      const sf = sameType.some(([r,c])=>c===fromC);
      const sr = sameType.some(([r,c])=>r===fromR);
      if (!sf) notation += String.fromCharCode(97+fromC);
      else if (!sr) notation += (8-fromR);
      else notation += String.fromCharCode(97+fromC) + (8-fromR);
    }
  }
  if (capture||type==='P') {
    if (type==='P') notation += String.fromCharCode(97+fromC);
    notation += 'x';
  }
  notation += String.fromCharCode(97+toC) + (8-toR);
  if (promo) notation += '=' + promo.toUpperCase();
  return notation;
}

// ── Rendering ──
function render() {
  const boardEl = document.getElementById('board');
  boardEl.innerHTML = '';
  const inCheck = isInCheck(STATE.board, STATE.turn);
  const kingPos = findKing(STATE.board, STATE.turn);

  for (let dr=0;dr<8;dr++) for (let dc=0;dc<8;dc++) {
    const r = STATE.flipped ? 7-dr : dr;
    const c = STATE.flipped ? 7-dc : dc;
    const sq = document.createElement('div');
    const isLight = (r+c)%2===0;
    sq.className = `square ${isLight?'light':'dark'}`;
    sq.dataset.r = r; sq.dataset.c = c;

    if (STATE.lastMove) {
      const {from,to} = STATE.lastMove;
      if ((r===from[0]&&c===from[1])||(r===to[0]&&c===to[1])) sq.classList.add('last-move');
    }
    if (STATE.selected && STATE.selected[0]===r && STATE.selected[1]===c) sq.classList.add('selected');
    if (inCheck && kingPos && r===kingPos[0] && c===kingPos[1]) sq.classList.add('check');

    const isLegalTarget = STATE.legalMoves.some(([mr,mc])=>mr===r&&mc===c);
    if (isLegalTarget) {
      const target = STATE.board[r][c];
      const dot = document.createElement('div');
      if (target) { dot.className = 'move-capture'; }
      else {
        const fromPiece = STATE.board[STATE.selected[0]][STATE.selected[1]];
        if (fromPiece && fromPiece.toUpperCase()==='P') {
          const dir = isColor(fromPiece)==='w' ? 1 : -1;
          if (r===STATE.selected[0]+dir && c===STATE.selected[1]) dot.className = 'move-capture';
          else dot.className = 'move-dot';
        } else dot.className = 'move-dot';
      }
      sq.appendChild(dot);
    }

    const piece = STATE.board[r][c];
    if (piece) {
      const pe = document.createElement('span');
      pe.className = 'piece';
      pe.textContent = PIECES[piece];
      const pc = isColor(piece);
      if (pc==='w') {
        pe.style.color = 'var(--white-piece)';
        pe.style.textShadow = '0 1px 3px rgba(0,0,0,0.4), -0.5px -0.5px 0 var(--white-piece-stroke), 0.5px 0.5px 0 var(--white-piece-stroke)';
      } else {
        pe.style.color = 'var(--black-piece)';
        pe.style.textShadow = '0 1px 3px rgba(0,0,0,0.3)';
      }
      sq.appendChild(pe);
    }

    sq.addEventListener('click', () => onSquareClick(r, c));
    boardEl.appendChild(sq);
  }

  // Coordinates
  const coordsRow = document.getElementById('coords-row');
  const coordsCol = document.getElementById('coords-col');
  coordsRow.innerHTML = ''; coordsCol.innerHTML = '';
  const files = 'abcdefgh', ranks = '12345678';
  for (let i=0;i<8;i++) {
    const fi = STATE.flipped ? 7-i : i;
    const ri = STATE.flipped ? i : 7-i;
    const fs = document.createElement('span'); fs.textContent = files[fi]; coordsCol.appendChild(fs);
    const rs = document.createElement('span'); rs.textContent = ranks[ri]; coordsRow.appendChild(rs);
  }

  updateStatus();
  updateMoveList();
  updateGameOver();
}

function updateStatus() {
  const el = document.getElementById('status');
  if (STATE.gameOver) {
    const res = STATE.gameResult;
    el.innerHTML = `<span class="turn-indicator ${res.winner||'white'}" style="opacity:0.3"></span>Game over — ${res.reason}`;
    return;
  }
  const colorName = STATE.turn==='w' ? 'White' : 'Black';
  const ic = STATE.turn==='w' ? 'white' : 'black';
  if (isInCheck(STATE.board, STATE.turn)) {
    el.innerHTML = `<span class="turn-indicator ${ic}"></span>${colorName} is in check`;
  } else {
    el.innerHTML = `<span class="turn-indicator ${ic}"></span>${colorName} to move`;
  }
}

function updateMoveList() {
  const el = document.getElementById('move-list');
  let html = '';
  for (let i=0;i<STATE.history.length;i+=2) {
    const num = Math.floor(i/2)+1;
    const w = STATE.history[i], b = STATE.history[i+1]||'';
    html += `<div class="move-row"><span class="move-number">${num}.</span><span class="move-white">${w}</span><span class="move-black">${b}</span></div>`;
  }
  el.innerHTML = html;
  el.scrollTop = el.scrollHeight;
}

function updateGameOver() {
  const overlay = document.getElementById('game-over');
  if (STATE.gameOver) {
    const text = document.getElementById('game-over-text');
    const sub = document.getElementById('game-over-sub');
    const res = STATE.gameResult;
    if (res.reason === 'Checkmate') {
      const winner = res.winner === 'white' ? 'White' : 'Black';
      const playerWon = (winner === 'White' && STATE.playerColor === 'w') || (winner === 'Black' && STATE.playerColor === 'b');
      text.textContent = playerWon ? 'You Win!' : 'You Lose';
      sub.textContent = 'by checkmate';
    } else {
      text.textContent = 'Draw';
      sub.textContent = res.reason;
    }
    overlay.style.display = 'flex';
  } else {
    overlay.style.display = 'none';
  }
}

// ── Promotion modal ──
function showPromotionModal(color) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  const choices = color==='w' ? ['Q','R','B','N'] : ['q','r','b','n'];
  overlay.innerHTML = `<div class="modal"><div class="modal-title">Promote pawn</div><div class="promotion-choices">${choices.map(c=>`<div class="promotion-choice">${PIECES[c]}</div>`).join('')}</div></div>`;
  document.body.appendChild(overlay);
  overlay.querySelectorAll('.promotion-choice').forEach((el,i) => {
    el.addEventListener('click', () => {
      const promo = choices[i];
      overlay.remove();
      const {fromR,fromC,toR,toC,color:pc,notation} = STATE.pendingPromotion;
      STATE.board[toR][toC] = promo;
      const fn = toAlgebraic(fromR,fromC,toR,toC,STATE.board[toR][toC],true,promo.toUpperCase(),STATE.castling,STATE.board);
      finalizeMove(notation+'='+promo.toUpperCase());
    });
  });
}

// ── Game logic ──
function onSquareClick(r, c) {
  if (STATE.gameOver) return;
  if (STATE.turn !== STATE.playerColor) return; // AI's turn

  if (STATE.selected && STATE.legalMoves.some(([mr,mc])=>mr===r&&mc===c)) {
    const [sr,sc] = STATE.selected;
    const piece = STATE.board[sr][sc];
    const type = piece.toUpperCase();
    const promoRow = isColor(piece)==='w' ? 0 : 7;

    STATE.selected = null;
    STATE.legalMoves = [];

    if (type==='P' && r===promoRow) {
      STATE.pendingPromotion = { fromR:sr, fromC:sc, toR:r, toC:c, color:isColor(piece) };
      showPromotionModal(isColor(piece));
      return;
    }

    STATE.lastMove = null;
    executePlayerMove(sr, sc, r, c);
    return;
  }

  const piece = STATE.board[r][c];
  if (piece && isColor(piece) === STATE.turn) {
    STATE.selected = [r, c];
    STATE.legalMoves = legalMovesFor(STATE.board, r, c, STATE.castling, STATE.enPassant);
  } else {
    STATE.selected = null;
    STATE.legalMoves = [];
  }
  render();
}

function executePlayerMove(fromR, fromC, toR, toC) {
  const piece = STATE.board[fromR][fromC];
  const color = isColor(piece);
  const captured = STATE.board[toR][toC];
  const type = piece.toUpperCase();

  STATE.stateHistory.push({
    board: boardToFen(STATE.board), turn: STATE.turn,
    castling: {...STATE.castling}, enPassant: STATE.enPassant,
    halfMove: STATE.halfMove, fullMove: STATE.fullMove, lastMove: STATE.lastMove,
  });

  const notation = toAlgebraic(fromR,fromC,toR,toC,piece,captured||STATE.enPassant,null,STATE.castling,STATE.board);

  STATE.board[toR][toC] = piece;
  STATE.board[fromR][fromC] = null;

  let isEP = false;
  if (STATE.enPassant) {
    const [er,ec] = STATE.enPassant;
    if (toR===er && toC===ec) { isEP = true; STATE.board[fromR][toC] = null; }
  }

  if (type==='K' && Math.abs(toC-fromC)===2) {
    const row = fromR;
    if (toC===6) { STATE.board[row][5]=STATE.board[row][7]; STATE.board[row][7]=null; }
    if (toC===2) { STATE.board[row][3]=STATE.board[row][0]; STATE.board[row][0]=null; }
  }

  if (type==='K') {
    if (color==='w') { STATE.castling.K=false; STATE.castling.Q=false; }
    else { STATE.castling.k=false; STATE.castling.q=false; }
  }
  if (type==='R') {
    if (fromR===7&&fromC===7) STATE.castling.K=false;
    if (fromR===7&&fromC===0) STATE.castling.Q=false;
    if (fromR===0&&fromC===7) STATE.castling.k=false;
    if (fromR===0&&fromC===0) STATE.castling.q=false;
  }
  if (toR===7&&toC===7) STATE.castling.K=false;
  if (toR===7&&toC===0) STATE.castling.Q=false;
  if (toR===0&&toC===7) STATE.castling.k=false;
  if (toR===0&&toC===0) STATE.castling.q=false;

  STATE.enPassant = null;
  if (type==='P' && Math.abs(toR-fromR)===2) STATE.enPassant = [(fromR+toR)/2, fromC];

  if (type==='P' || captured || isEP) STATE.halfMove = 0;
  else STATE.halfMove++;

  STATE.lastMove = { from:[fromR,fromC], to:[toR,toC] };

  if (STATE.turn==='b') STATE.fullMove++;
  STATE.turn = opponent(STATE.turn);

  let finalNotation = notation;
  const allMoves = allLegalMoves(STATE.turn, STATE.board, STATE.castling, STATE.enPassant);
  if (allMoves.length===0) {
    if (isInCheck(STATE.board, STATE.turn)) { finalNotation+='#'; STATE.gameOver=true; STATE.gameResult={winner:STATE.turn==='w'?'black':'white',reason:'Checkmate'}; }
    else { STATE.gameOver=true; STATE.gameResult={reason:'Stalemate'}; }
  } else if (isInCheck(STATE.board, STATE.turn)) {
    finalNotation += '+';
  } else {
    const pieces = [];
    for (let r=0;r<8;r++) for (let c=0;c<8;c++) if (STATE.board[r][c]) pieces.push(STATE.board[r][c]);
    if (pieces.length===2) { STATE.gameOver=true; STATE.gameResult={reason:'Insufficient material'}; }
    else if (STATE.halfMove>=100) { STATE.gameOver=true; STATE.gameResult={reason:'50-move rule'}; }
  }

  STATE.history.push(finalNotation);
  render();

  if (!STATE.gameOver && STATE.turn === STATE.aiColor) {
    setTimeout(aiMove, 100);
  }
}

function finalizeMove(notation) {
  let finalNotation = notation;
  if (STATE.turn==='b') STATE.fullMove++;
  STATE.turn = opponent(STATE.turn);

  const allMoves = allLegalMoves(STATE.turn, STATE.board, STATE.castling, STATE.enPassant);
  if (allMoves.length===0) {
    if (isInCheck(STATE.board, STATE.turn)) { finalNotation+='#'; STATE.gameOver=true; STATE.gameResult={winner:STATE.turn==='w'?'black':'white',reason:'Checkmate'}; }
    else { STATE.gameOver=true; STATE.gameResult={reason:'Stalemate'}; }
  } else if (isInCheck(STATE.board, STATE.turn)) {
    finalNotation += '+';
  } else {
    const pieces = [];
    for (let r=0;r<8;r++) for (let c=0;c<8;c++) if (STATE.board[r][c]) pieces.push(STATE.board[r][c]);
    if (pieces.length===2) { STATE.gameOver=true; STATE.gameResult={reason:'Insufficient material'}; }
    else if (STATE.halfMove>=100) { STATE.gameOver=true; STATE.gameResult={reason:'50-move rule'}; }
  }

  STATE.history.push(finalNotation);
  render();

  if (!STATE.gameOver && STATE.turn === STATE.aiColor) {
    setTimeout(aiMove, 100);
  }
}

// ── Controls ──
function newGame() {
  STATE.board = fenToBoard(INITIAL_FEN);
  STATE.turn = 'w';
  STATE.castling = {K:true,Q:true,k:true,q:true};
  STATE.enPassant = null;
  STATE.halfMove = 0;
  STATE.fullMove = 1;
  STATE.history = [];
  STATE.stateHistory = [];
  STATE.selected = null;
  STATE.legalMoves = [];
  STATE.lastMove = null;
  STATE.gameOver = false;
  STATE.gameResult = null;
  STATE.pendingPromotion = null;
  STATE.aiThinking = false;
  render();
}

function undoMove() {
  if (STATE.stateHistory.length < 2) return;
  // Undo both AI and player move
  const prev = STATE.stateHistory.pop();
  const prev2 = STATE.stateHistory.pop();
  STATE.board = fenToBoard(prev2.board);
  STATE.turn = prev2.turn;
  STATE.castling = prev2.castling;
  STATE.enPassant = prev2.enPassant;
  STATE.halfMove = prev2.halfMove;
  STATE.fullMove = prev2.fullMove;
  STATE.lastMove = prev2.lastMove;
  STATE.gameOver = false;
  STATE.gameResult = null;
  if (STATE.history.length >= 2) STATE.history.splice(-2);
  STATE.selected = null;
  STATE.legalMoves = [];
  render();
}

function flipBoard() {
  STATE.flipped = !STATE.flipped;
  STATE.selected = null;
  STATE.legalMoves = [];
  render();
}

// ── Start screen ──
document.getElementById('pick-white').addEventListener('click', () => {
  STATE.playerColor = 'w';
  STATE.aiColor = 'b';
  document.getElementById('start-screen').style.display = 'none';
  document.getElementById('game-screen').style.display = 'flex';
  newGame();
});

document.getElementById('pick-black').addEventListener('click', () => {
  STATE.playerColor = 'b';
  STATE.aiColor = 'w';
  document.getElementById('start-screen').style.display = 'none';
  document.getElementById('game-screen').style.display = 'flex';
  newGame();
  // AI moves first
  setTimeout(aiMove, 300);
});

document.getElementById('btn-new').addEventListener('click', newGame);
document.getElementById('btn-undo').addEventListener('click', undoMove);
document.getElementById('btn-flip').addEventListener('click', flipBoard);
document.getElementById('btn-restart').addEventListener('click', () => {
  document.getElementById('game-over').style.display = 'none';
  newGame();
});
