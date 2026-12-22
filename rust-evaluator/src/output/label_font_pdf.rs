use super::label_font::{self, LocalFace, ShapedLines};
use rustybuzz::ttf_parser::Face;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, fmt::Write};
use subsetter::{subset, GlyphRemapper};

pub(crate) struct PdfEmbeddedFont {
    pub lines: BTreeMap<String, ShapedLines>,
    // One CID per (original GID, exact source Unicode). A composed and
    // decomposed spelling can have the same subset GID but distinct CIDs.
    cids: BTreeMap<(u16, String), u16>,
    bytes: Vec<u8>,
    map: Vec<u8>,
    widths: String,
    cmap: String,
    name: String,
    bbox: String,
    ascent: i32,
    descent: i32,
}
pub(crate) fn unicode_hex(text: &str) -> String {
    text.encode_utf16().map(|x| format!("{x:04X}")).collect()
}
fn bytes_stream(data: &[u8], extra: &str) -> Vec<u8> {
    let mut bytes = format!("<< /Length {} {extra} >>\nstream\n", data.len()).into_bytes();
    bytes.extend(data);
    bytes.extend(b"\nendstream");
    bytes
}
impl PdfEmbeddedFont {
    pub(crate) fn new(
        local: &LocalFace,
        texts: impl IntoIterator<Item = String>,
    ) -> Result<Self, String> {
        let lines = label_font::shape_texts(local, texts)?;
        let f =
            Face::parse(&local.data, local.index).map_err(|_| "Invalid selected label font.")?;
        let units = f.units_per_em();
        let mut mapper = GlyphRemapper::new();
        let mut cids = BTreeMap::new();
        let mut ordered = vec![(0, String::new())];
        for line in lines.values().flatten() {
            for g in line.iter().flat_map(|c| &c.glyphs) {
                mapper.remap(g.id);
                let key = (g.id, g.unicode.clone());
                if !cids.contains_key(&key) {
                    let cid = u16::try_from(ordered.len())
                        .map_err(|_| "Too many distinct label glyphs in PDF.")?;
                    cids.insert(key.clone(), cid);
                    ordered.push(key);
                }
            }
        }
        let bytes = subset(&local.data, local.index, &mapper)
            .map_err(|e| format!("Could not subset local label font: {e}"))?;
        let parsed = Face::parse(&bytes, 0).map_err(|_| "Invalid PDF subset font.")?;
        if parsed.number_of_glyphs() >= f.number_of_glyphs() || bytes.len() >= local.data.len() {
            return Err("Label font could not be reduced to a used-glyph subset.".into());
        }
        let map: Vec<_> = ordered
            .iter()
            .flat_map(|(gid, _)| mapper.get(*gid).expect("remapped used glyph").to_be_bytes())
            .collect();
        let mut widths = String::new();
        for (i, (gid, _)) in ordered.iter().enumerate().skip(1) {
            let advance = f
                .glyph_hor_advance(rustybuzz::ttf_parser::GlyphId(*gid))
                .ok_or("Missing font glyph width.")?;
            if parsed.glyph_hor_advance(rustybuzz::ttf_parser::GlyphId(mapper.get(*gid).unwrap()))
                != Some(advance)
            {
                return Err("PDF subset changed glyph advance.".into());
            }
            write!(
                widths,
                "{i} [{}] ",
                (f64::from(advance) * 1000.0 / f64::from(units)).round() as u32
            )
            .unwrap();
        }
        let mut cmap=String::from("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n");
        for (group, chunk) in ordered[1..].chunks(100).enumerate() {
            writeln!(cmap, "{} beginbfchar", chunk.len()).unwrap();
            for (i, (_, text)) in chunk.iter().enumerate() {
                writeln!(
                    cmap,
                    "<{:04X}> <{}>",
                    group * 100 + i + 1,
                    unicode_hex(text)
                )
                .unwrap();
            }
            cmap.push_str("endbfchar\n");
        }
        cmap.push_str("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n");
        // Subset tag distinguishes different glyph programs of the same
        // original face when PDFs are later combined.
        let digest = Sha256::digest(&bytes);
        let prefix: String = digest[..6]
            .iter()
            .map(|b| char::from(b'A' + b % 26))
            .collect();
        let name = format!("{prefix}+{}", local.identity.post_script_name);
        let scale = |v: i16| (f64::from(v) * 1000.0 / f64::from(units)).round() as i32;
        let bbox = f.global_bounding_box();
        Ok(Self {
            lines,
            cids,
            bytes,
            map,
            widths,
            cmap,
            name,
            bbox: format!(
                "{} {} {} {}",
                scale(bbox.x_min),
                scale(bbox.y_min),
                scale(bbox.x_max),
                scale(bbox.y_max)
            ),
            ascent: scale(f.ascender()),
            descent: scale(f.descender()),
        })
    }
    pub(crate) fn cid(&self, gid: u16, text: &str) -> u16 {
        self.cids[&(gid, text.to_owned())]
    }
    // Objects: Type0, CID font, descriptor, font program, ToUnicode, CIDToGID.
    pub(crate) fn objects(&self, id: usize) -> Vec<Vec<u8>> {
        let name = &self.name;
        let cid = id + 1;
        let descriptor = id + 2;
        let program = id + 3;
        let unicode = id + 4;
        let mapping = id + 5;
        vec![
            format!("<< /Type /Font /Subtype /Type0 /BaseFont /{name} /Encoding /Identity-H /DescendantFonts [{cid} 0 R] /ToUnicode {unicode} 0 R >>").into_bytes(),
            format!("<< /Type /Font /Subtype /CIDFontType2 /BaseFont /{name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 /W [{}] /FontDescriptor {descriptor} 0 R /CIDToGIDMap {mapping} 0 R >>",self.widths).into_bytes(),
            format!("<< /Type /FontDescriptor /FontName /{name} /Flags 5 /FontBBox [{}] /Ascent {} /Descent {} /CapHeight {} /StemV 80 /ItalicAngle 0 /FontFile2 {program} 0 R >>",self.bbox,self.ascent,self.descent,self.ascent).into_bytes(),
            bytes_stream(&self.bytes,&format!("/Length1 {}",self.bytes.len())),
            bytes_stream(self.cmap.as_bytes(),""),
            bytes_stream(&self.map,"")
        ]
    }
}
