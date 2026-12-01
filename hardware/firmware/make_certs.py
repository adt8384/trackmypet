"""Regenerates trackmypet_tag/src/root_certs.h from the Mozilla CA bundle (pip install certifi)."""
import certifi, re, os
pem = open(certifi.where()).read()
blocks = re.findall(r'# Label: "([^"]+)"\n.*?(-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----)', pem, re.S)
order = ["ISRG Root X1", "GTS Root R1", "ISRG Root X2", "GTS Root R4"]
got = {l: c for l, c in blocks if l in order}
out = ['/* Root CAs the tag trusts for HTTPS (Mozilla CA bundle via certifi).',
       " * Render serves certificates issued by Let's Encrypt (ISRG) or Google Trust Services (GTS);",
       ' * each root goes in its own modem security tag and the firmware tries them in turn,',
       ' * remembering the one that worked. Regenerate: hardware/firmware/make_certs.py */', '#pragma once', '']
names = []
for l in order:
    var = "ca_" + re.sub(r'\W+', '_', l.lower()).strip('_')
    names.append((var, l))
    lines = "\n".join('\t"%s\\n"' % x for x in got[l].strip().split("\n"))
    out.append(f'static const char {var}[] =\n{lines};\n')
out.append('static const struct { const char *name; const char *pem; } root_cas[] = {')
out += [f'\t{{"{l}", {v}}},' for v, l in names]
out.append('};')
open(os.path.join(os.path.dirname(__file__), "trackmypet_tag", "src", "root_certs.h"), "w").write("\n".join(out) + "\n")
print("wrote", len(names), "root CAs")
