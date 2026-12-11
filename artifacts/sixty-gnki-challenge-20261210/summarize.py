"""Verify and score paired BO1 batches without rounding the pass criteria."""
from collections import Counter
import argparse
import json
from pathlib import Path
import random

def read(paths, expected_pairs):
    rows = {}
    issues = []
    for file in paths:
        for line in file.read_text().splitlines():
            row = json.loads(line)
            key = row['seed'], row['seat']
            if key in rows:
                issues.append([key, 'duplicate'])
            rows[key] = row
            if row.get('error') or row['scriptErrors'] or row.get('winner') not in (0, 1, 2):
                issues.append([key, row.get('error'), row['scriptErrors'], row.get('winner')])
    if len(rows) != 2*expected_pairs:
        issues.append(['row count', len(rows), 2*expected_pairs])
    for seed in sorted({seed for seed, _ in rows}):
        first = rows.get((seed, 0))
        second = rows.get((seed, 1))
        if not first or not second:
            issues.append([seed, 'missing seat'])
            continue
        if first['openingHands'] != list(reversed(second['openingHands'])):
            issues.append([seed, 'hand or seat mismatch'])
    if issues:
        raise ValueError(issues)
    return rows

def outcomes(rows):
    by_seat = []
    for seat in (0, 1):
        counts = Counter(1 if r['winner']==s else 0 if r['winner']==2 else -1
                         for (_,s), r in rows.items() if s==seat)
        by_seat.append(dict(wins=counts[1], losses=counts[-1], draws=counts[0]))
    return by_seat

def ci(clusters):
    generator=random.Random(20261210)
    n=len(clusters)
    values=sorted(100*sum(generator.choices(clusters,k=n))/(2*n) for _ in range(10000))
    return [round(values[250],2),round(values[9750],2)]

def summarize(base, candidate, direct):
    if set(base)!=set(candidate):
        raise ValueError('Amazoness pairing keys differ')
    for key in base:
        _,seat=key
        if base[key]['openingHands'][1-seat]!=candidate[key]['openingHands'][1-seat]:
            raise ValueError(f'Amazoness hand differs: {key}')
    base_wins={key:int(row['winner']==key[1]) for key,row in base.items()}
    cand_wins={key:int(row['winner']==key[1]) for key,row in candidate.items()}
    direct_wins={key:int(row['winner']==key[1]) for key,row in direct.items()}
    changes={key:cand_wins[key]-base_wins[key] for key in sorted(base)}
    paired=Counter(changes.values())
    clusters=[changes[seed,0]+changes[seed,1] for seed,seat in changes if seat==0]
    direct_clusters=[direct_wins[seed,0]+direct_wins[seed,1] for seed,seat in direct_wins if seat==0]
    return dict(
        amazon=dict(baseline=outcomes(base),candidate=outcomes(candidate),net=paired[1]-paired[-1],
                    flips_up=paired[1],flips_down=paired[-1],interval_points=ci(clusters)),
        direct=dict(candidate=outcomes(direct),total_wins=sum(direct_wins.values()),
                    rate=sum(direct_wins.values())/len(direct_wins),interval_pct=ci(direct_clusters)),
        passed=paired[1]>paired[-1] and 2*sum(direct_wins.values())>len(direct_wins),
    )

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--pairs',type=int,default=100)
    parser.add_argument('--base',type=Path,nargs='+',required=True)
    parser.add_argument('--candidate',type=Path,nargs='+',required=True)
    parser.add_argument('--direct',type=Path,nargs='+',required=True)
    args=parser.parse_args()
    groups=[read(paths,args.pairs) for paths in (args.base,args.candidate,args.direct)]
    print(json.dumps(summarize(*groups),ensure_ascii=False,indent=2))
