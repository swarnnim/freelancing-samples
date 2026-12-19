"""Round 7+8 merge push: 10 merged demo pages live to swarnnim/freelancing-samples.
Git Data API (blobs/trees/commits, no force), same pattern as round7 push.
Push set (14 files): the 13 merged files from round7-8-merge/ plus a
clinic-bot-demo-v5/ copy of the merged clinic file with canonical/og/JSON-LD
URLs swapped to the v5 URL (v4->v5 is same length, size unchanged 83,462 B).
Homepage and Round 7 innovator pages untouched. Sam approved 19 Dec 13:20 IST.
"""
import importlib.util, os

spec = importlib.util.spec_from_file_location("gh", "/home/hatch/workspace/custom-connectors/custom.github/bin/github_helper.py")
gh = importlib.util.module_from_spec(spec); spec.loader.exec_module(gh)

REPO = "swarnnim/freelancing-samples"
FINAL = "/home/hatch/workspace/freelancing/level-up-2026-12-19/round7-8-push"

def head_and_tree():
    s, b = gh.call("GET", f"/repos/{REPO}/git/ref/heads/main")
    assert s == 200, (s, b)
    head = b["object"]["sha"]
    s, b = gh.call("GET", f"/repos/{REPO}/git/commits/{head}")
    assert s == 200, (s, b)
    return head, b["tree"]["sha"]

files = []
for root, _, names in os.walk(FINAL):
    for n in sorted(names):
        local = os.path.join(root, n)
        repo_path = os.path.relpath(local, FINAL)
        files.append((repo_path, local))
files.sort()
print(f"{len(files)} files to push")

head, base_tree = head_and_tree()
print("HEAD", head[:7], "base tree", base_tree[:7])
entries = []
for repo_path, local in files:
    raw = open(local, "rb").read()
    payload = {"content": raw.decode("utf-8"), "encoding": "utf-8"}
    s, b = gh.call("POST", f"/repos/{REPO}/git/blobs", payload)
    assert s in (200, 201), (repo_path, s, b)
    print("blob", repo_path, b["sha"][:7], len(raw), "bytes")
    entries.append({"path": repo_path, "mode": "100644", "type": "blob", "sha": b["sha"]})

s, b = gh.call("POST", f"/repos/{REPO}/git/trees", {"base_tree": base_tree, "tree": entries})
assert s in (200, 201), (s, b)
new_tree = b["sha"]
msg = ("Round 7+8 merge: 10 merged demo pages live\n\n"
       "- Merges Round 8 functionality (Counter Flip CSS-3D tilt, clinic bot v5\n"
       "  reload-safe, AI Lead Agent trace panel, SEO pass) into the Round 7 3D\n"
       "  design for the 10 demo pages held back from the Round 7 push.\n"
       "- counter-flip-demo (50,561 B), replygap-replay (46,076 B),\n"
       "  revenue-leak-calculator (33,137 B), clinic-bot-v4 (83,462 B),\n"
       "  lead-leak-checker (45,567 B), leak-tools index + 3 tools,\n"
       "  clinics (13,617 B), d2c (13,243 B), coaching (13,236 B),\n"
       "  blutui-demo (36,307 B).\n"
       "- Clinic file pushed to BOTH clinic-bot-v4/ and clinic-bot-demo-v5/\n"
       "  (v5 copy has canonical/og/JSON-LD pointing at the v5 URL); both serve\n"
       "  the merged v5-labelled file. Note: clinic-bot-v4/ was 404 before this.\n"
       "- QA: tags 13/13 clean, inline JS node --check pass, JSON-LD valid,\n"
       "  zero invalid colour tokens, zero staging-only links.\n"
       "- Homepage and Round 7 innovator pages untouched. Sam approved the push\n"
       "  19 Dec 13:20 IST; live-browser click-through still outstanding.")
s, b = gh.call("POST", f"/repos/{REPO}/git/commits", {"message": msg, "tree": new_tree, "parents": [head]})
assert s in (200, 201), (s, b)
new_commit = b["sha"]
print("new commit", new_commit)
s, b = gh.call("PATCH", f"/repos/{REPO}/git/refs/heads/main", {"sha": new_commit, "force": False})
assert s == 200, (s, b)
print("ref update OK ->", new_commit)
print("COMMIT", new_commit)
