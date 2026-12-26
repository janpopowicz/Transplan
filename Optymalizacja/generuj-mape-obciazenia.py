import gzip
import json
import math
import sys
from pathlib import Path

if len(sys.argv) not in {5, 6}:
    raise SystemExit("Użycie: generuj-mape-obciazenia.py projekt.json obciazenie.geojson drogi.json.gz mapa.html [fragment.html]")
project_file, track_file, roads_file, html_file = map(Path, sys.argv[1:5])
fragment_file = Path(sys.argv[5]) if len(sys.argv) == 6 else None
source = Path(__file__).with_name('mapa-obciazenia.template.html').read_text()
track_data = json.loads(track_file.read_text())
project = json.loads(project_file.read_text())
labels = {}
label_order = ['Teatr Słowackiego','Rondo Mogilskie','Rondo Grzegórzeckie','Plac Centralny im. R. Reagana','Czerwone Maki P+R','Borek Fałęcki','Nowy Bieżanów P+R','Górka Narodowa P+R','Bronowice Małe','Mały Płaszów P+R','Wzgórza Krzesławickie','Pleszów','Os. Piastów','Mistrzejowice','Kurdwanów P+R','Teatr Bagatela','Starowiślna','Rondo Czyżyńskie','Salwator','Krowodrza Górka P+R']
stops = json.loads(Path('public/stops.json').read_text())['stops'] + project['localStops'] + project['movedStops']
for stop in stops:
    name = stop.get('stationName') or stop['name'].rsplit(' ', 1)[0]
    if name in label_order and 'tram' in stop['modes']:
        labels.setdefault(name, (stop['lon'], stop['lat']))
labels = [[name.replace(' im. R. Reagana','').replace(' P+R',''), [round(v*100000) for v in labels[name]]] for name in label_order if name in labels]

def quantize(points,step=100000):
    coords=[]
    for x,y in points:
        coordinate = [round(x*step),round(y*step)]
        if not coords or coordinate!=coords[-1]:
            coords.append(coordinate)
    return coords

tracks=[]
for f in track_data['features']:
    p=f['properties']
    q=quantize(f['geometry']['coordinates'])
    if len(q)>1:
        tracks.append([q,p['am'],p['pm'],p['lines'],p['way'] is None])

active=[p for geom,am,pm,lines,uncertain in tracks if lines for p in geom]
minlon=min(p[0] for p in active)/100000-.004
minlat=min(p[1] for p in active)/100000-.003
maxlon=max(p[0] for p in active)/100000+.004
maxlat=max(p[1] for p in active)/100000+.003
extents=[[minlon,minlat],[maxlon,maxlat]]
def simplify(coords,tolerance=7):
    if len(coords)<=2: return coords
    out=[coords[0]]
    for pos in coords[1:-1]:
        if math.hypot((pos[0]-out[-1][0])*.65,(pos[1]-out[-1][1]))*111195>=tolerance:
            out.append(pos)
    return out+[coords[-1]]

roads=[]
with gzip.open(roads_file, 'rt') as reader:
    for v in json.load(reader)['elements']:
        tag=v.get('tags',{}).get('highway')
        if tag not in {'motorway','trunk','primary','secondary'}:
            continue
        road=[(w['lon'],w['lat']) for w in v.get('geometry',[])]
        if not any(minlon-.003<x<maxlon+.003 and minlat-.003<y<maxlat+.003 for x,y in road):
            continue
        road=quantize(simplify(road,14))
        if len(road)>=2:roads.append(road)
data={'tracks':tracks,'roads':roads,'labels':labels,'extent':extents,'maxima':track_data['summary']['maxima']}
content = source.replace('__KRAKOW_MAP_DATA__',json.dumps(data,ensure_ascii=False,separators=(',',':')))
if fragment_file:
    if len(content.encode()) >= 1_000_000:
        raise ValueError("Fragment mapy przekracza 1 MB.")
    fragment_file.write_text(content)
html_file.write_text('''<!doctype html>
<html lang="pl">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Obciążenie torów tramwajowych · Kraków</title>
<style>
:root { color-scheme:light dark; --foreground:light-dark(#17252b,#edf4f8); --muted:light-dark(#e7eef0,#21313b); --muted-foreground:light-dark(#63717b,#9faeba); --font-size-base:14px; --blue:light-dark(#2366b1,#76afff);--purple:light-dark(#7948ae,#bd9bfa);--orange:light-dark(#aa4412,#ffaf6c);--red:light-dark(#cb2c34,#ff7d87); }
body { margin:0; padding:clamp(12px,3vw,34px); font:14px system-ui,sans-serif; background:light-dark(#f8fbfc,#101b22); }
main { max-width:1120px; margin:auto; }
</style>
<main>
'''+content+'</main></html>\n')
print(f'{len(content.encode())} B, {len(tracks)} fragmentów toru, {len(roads)} dróg.')
