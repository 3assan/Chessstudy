// Paul Morphy vs the Duke of Brunswick and Count Isouard, Paris 1858 (public domain game).
// Notes written for this app.
export const SAMPLE_PGN = `[Event "Paris Opera"]
[Site "Paris FRA"]
[Date "1858.11.02"]
[Round "?"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

{ The Opera Game: a short lesson in development, open lines and initiative. }
1. e4 e5 2. Nf3 d6 { Philidor's Defence: solid but passive. } 3. d4 Bg4 $6
{ Pinning the knight, but Black will soon have to give up the bishop pair. }
( 3... exd4 { is the main line, keeping the centre tension. } 4. Nxd4 Nf6 5. Nc3 )
4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 { Threatening mate on f7. } 6... Nf6 7. Qb3
{ A double attack on f7 and b7. } 7... Qe7 8. Nc3 { Morphy keeps developing
rather than grabbing the b7 pawn. } 8... c6 9. Bg5 b5 $2 10. Nxb5 $1 cxb5
11. Bxb5+ Nbd7 12. O-O-O { Every White piece joins the attack. } 12... Rd8
13. Rxd7 $1 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ $3 { The famous queen
sacrifice. } 16... Nxb8 17. Rd8# 1-0
`;
