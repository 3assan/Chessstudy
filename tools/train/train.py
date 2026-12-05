"""Train the diagram square classifier and export it for the browser.

Usage: python3 train.py data1.npz [data2.npz ...] OUT.json
Model: 3 conv blocks + 2 dense layers on 32x32 grayscale squares, 13 classes.
The export is JSON with float16-rounded weights, read by src/squarenet.js.
"""
import json, sys
import numpy as np
import torch, torch.nn as nn, torch.nn.functional as F

torch.set_num_threads(2)

class Net(nn.Module):
    def __init__(self):
        super().__init__()
        self.c1 = nn.Conv2d(1, 16, 3, padding=1)
        self.c2 = nn.Conv2d(16, 32, 3, padding=1)
        self.c3 = nn.Conv2d(32, 48, 3, padding=1)
        self.f1 = nn.Linear(48 * 4 * 4, 96)
        self.f2 = nn.Linear(96, 13)
    def forward(self, x):
        x = F.max_pool2d(F.relu(self.c1(x)), 2)
        x = F.max_pool2d(F.relu(self.c2(x)), 2)
        x = F.max_pool2d(F.relu(self.c3(x)), 2)
        x = F.relu(self.f1(x.flatten(1)))
        return self.f2(x)

def main():
    *ins, out = sys.argv[1:]
    X = np.concatenate([np.load(f)['X'] for f in ins]); y = np.concatenate([np.load(f)['y'] for f in ins])
    X = torch.tensor(X, dtype=torch.float32).unsqueeze(1) / 255.0
    y = torch.tensor(y)
    n = len(y); idx = torch.randperm(n); X, y = X[idx], y[idx]
    nv = min(5000, n // 10)
    Xv, yv, Xt, yt = X[:nv], y[:nv], X[nv:], y[nv:]
    net = Net()
    opt = torch.optim.Adam(net.parameters(), 2e-3)
    epochs = 12
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 3e-3, total_steps=epochs * ((len(yt) + 255) // 256))
    for ep in range(epochs):
        net.train()
        perm = torch.randperm(len(yt))
        for i in range(0, len(yt), 256):
            b = perm[i:i + 256]
            loss = F.cross_entropy(net(Xt[b]), yt[b], label_smoothing=0.05)
            opt.zero_grad(); loss.backward(); opt.step(); sched.step()
        net.eval()
        with torch.no_grad():
            acc = (net(Xv).argmax(1) == yv).float().mean().item()
        print(f'epoch {ep} loss {loss.item():.3f} val acc {acc:.4f}', flush=True)
    torch.save(net.state_dict(), out.replace('.json', '.pt'))
    w = {k: {'shape': list(v.shape), 'data': [round(float(x), 5) for x in v.flatten().tolist()]} for k, v in net.state_dict().items()}
    with open(out, 'w') as f:
        json.dump(w, f, separators=(',', ':'))

if __name__ == '__main__':
    main()
