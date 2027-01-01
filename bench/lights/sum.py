import csv
import statistics
import sys
from pathlib import Path

root = Path(sys.argv[1])
for side in (1, 2, 4, 8, 16):
    for mode in ('loop', 'grid'):
        times = []
        for pair in range(1, 8):
            path = root / f'{mode}{side}-{pair}.csv'
            with path.open() as file:
                rows = csv.reader(file)
                next(rows)
                values = list(zip(*rows))
            sample = [statistics.median(map(float, col)) for col in values[:3]]
            times.append(sample)
            print(path.stem, *sample, 'load', path.with_suffix('.load').read_text().split()[:3])
        print(side**2, mode, 'frame/cpu/gpu ms', *map(statistics.median, zip(*times)))
