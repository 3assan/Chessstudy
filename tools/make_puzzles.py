"""Builds the puzzle library from the Lichess puzzle database (CC0, https://database.lichess.org/#puzzles).

    curl -sL https://database.lichess.org/lichess_db_puzzle.csv.zst | zstd -dc | python3 tools/make_puzzles.py public/puzzles

Keeps well-tested, popular puzzles: up to PER puzzles for each theme and rating band.
Writes index.json (themes and counts) and one <theme>.json per theme, each a list of
[id, fen, moves, rating]: as in the database, fen is the position BEFORE the opponent's
move, and moves starts with that move; the app plays it before the student's turn.
"""
import csv, json, os, sys

THEMES = {  # Lichess theme key: label shown to teachers
    'mateIn1': 'Mate in 1', 'mateIn2': 'Mate in 2', 'mateIn3': 'Mate in 3', 'backRankMate': 'Back-rank mate',
    'smotheredMate': 'Smothered mate', 'fork': 'Fork', 'pin': 'Pin', 'skewer': 'Skewer',
    'discoveredAttack': 'Discovered attack', 'doubleCheck': 'Double check', 'hangingPiece': 'Hanging piece',
    'trappedPiece': 'Trapped piece', 'sacrifice': 'Sacrifice', 'deflection': 'Deflection', 'attraction': 'Attraction',
    'clearance': 'Clearance', 'interference': 'Interference', 'xRayAttack': 'X-ray attack', 'zugzwang': 'Zugzwang',
    'quietMove': 'Quiet move', 'defensiveMove': 'Defensive move', 'promotion': 'Promotion',
    'advancedPawn': 'Advanced pawn', 'opening': 'Opening', 'middlegame': 'Middlegame', 'endgame': 'Endgame',
    'rookEndgame': 'Rook endgame', 'pawnEndgame': 'Pawn endgame', 'queenEndgame': 'Queen endgame',
    'knightEndgame': 'Knight endgame', 'bishopEndgame': 'Bishop endgame', 'crushing': 'Winning advantage',
    'equality': 'Save the draw',
}
BANDS = [(0, 1000), (1000, 1400), (1400, 1800), (1800, 2200), (2200, 9999)]
PER = 60

def main(out):
    os.makedirs(out, exist_ok=True)
    got = {t: [[] for _ in BANDS] for t in THEMES}
    for row in csv.DictReader(sys.stdin):
        try:
            rating, rd, pop, plays = int(row['Rating']), int(row['RatingDeviation']), int(row['Popularity']), int(row['NbPlays'])
        except (KeyError, ValueError):
            continue
        if pop < 85 or plays < 300 or rd > 90:
            continue
        moves = row['Moves'].split()
        if len(moves) < 2 or len(moves) > 21:
            continue
        band = next(i for i, (lo, hi) in enumerate(BANDS) if lo <= rating < hi)
        for t in row['Themes'].split():
            if t in got and len(got[t][band]) < PER:
                got[t][band].append([row['PuzzleId'], row['FEN'], row['Moves'], rating])
    index = []
    for t, label in THEMES.items():
        items = sorted((p for b in got[t] for p in b), key=lambda p: p[3])
        if not items:
            continue
        with open(os.path.join(out, t + '.json'), 'w') as f:
            json.dump(items, f, separators=(',', ':'))
        index.append({'id': t, 'name': label, 'count': len(items), 'bands': [len(b) for b in got[t]]})
    with open(os.path.join(out, 'index.json'), 'w') as f:
        json.dump({'source': 'Lichess puzzle database (CC0)', 'bands': [[lo, hi] for lo, hi in BANDS], 'themes': index}, f, indent=1)
    print(f'{len(index)} themes, {sum(x["count"] for x in index)} entries', file=sys.stderr)

if __name__ == '__main__':
    main(sys.argv[1])
