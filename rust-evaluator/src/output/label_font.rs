//! Presentation-only access to an installed, affirmatively licensed fixed-cell face.
//! No font bytes cross the host/display protocol or become product assets.
use fontdb::{Database, Source, Stretch, Style, Weight};
use rustybuzz::{
    shape,
    ttf_parser::{gsub::SubstitutionSubtable, name_id, Face as ParsedFace, GlyphId, Tag},
    Face, UnicodeBuffer,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::PathBuf,
    sync::OnceLock,
};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LabelFontIdentity {
    pub family: String,
    pub post_script_name: String,
    pub fingerprint: String,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelCluster {
    pub text: String,
    pub advances_em: Vec<f64>,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelTextReceipt {
    pub text: String,
    pub lines: Vec<Vec<LabelCluster>>,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelPresentation {
    pub face: Option<LabelFontIdentity>,
    pub texts: Vec<LabelTextReceipt>,
    pub unsupported: Vec<String>,
    pub error: Option<String>,
    pub numeric_projection_safe: bool,
}

pub(crate) struct LocalFace {
    pub identity: LabelFontIdentity,
    path: PathBuf,
    pub index: u32,
    pub data: Vec<u8>,
    modified: Option<std::time::SystemTime>,
    numeric_projection_safe: bool,
}

#[derive(Clone, Debug)]
pub(crate) struct ShapedGlyph {
    pub id: u16,
    pub unicode: String,
}
#[derive(Clone, Debug)]
pub(crate) struct ShapedCluster {
    pub text: String,
    pub glyphs: Vec<ShapedGlyph>,
    pub advances_em: Vec<f64>,
}

fn normalized(text: &str) -> String {
    text.replace("\r\n", "\n").replace('\r', "\n")
}
fn fingerprint(data: &[u8], index: u32) -> String {
    let mut digest = Sha256::new();
    digest.update(data);
    digest.update(index.to_be_bytes());
    format!("{:x}", digest.finalize())
}
fn permits_subset_embedding(fs_type: u16, declaration: &str) -> bool {
    let text = declaration.to_ascii_lowercase();
    fs_type == 0
        && text.contains("is licensed under the sil open font license")
        && text.contains("version 1.1")
        && !text.contains("not licensed")
        && !text.contains("embedding prohibited")
        && !text.contains("no subsetting")
}
fn licensed(face: &ParsedFace<'_>) -> bool {
    let Some(os2) = face.raw_face().table(Tag::from_bytes(b"OS/2")) else {
        return false;
    };
    let Some(fs_type) = os2.get(8..10).map(|v| u16::from_be_bytes([v[0], v[1]])) else {
        return false;
    };
    // fsType alone is not an affirmative license. Admit known OFL 1.1
    // declarations only; all other licenses are deliberately unavailable.
    let declaration = face
        .names()
        .into_iter()
        .filter(|n| n.name_id == name_id::LICENSE)
        .filter_map(|n| n.to_string())
        .any(|n| permits_subset_embedding(fs_type, &n));
    declaration && !face.is_variable() && face.raw_face().table(Tag::from_bytes(b"glyf")).is_some()
}
pub(crate) fn shape_line(face: &Face<'_>, line: &str) -> Result<Vec<ShapedCluster>, String> {
    if line.is_empty() {
        return Ok(Vec::new());
    }
    if line.chars().any(char::is_control) {
        return Err("Label contains an unsupported control character.".into());
    }
    let mut buffer = UnicodeBuffer::new();
    buffer.push_str(line);
    buffer.guess_segment_properties();
    let result = shape(face, &[], buffer);
    let infos = result.glyph_infos();
    let positions = result.glyph_positions();
    let units = face.units_per_em();
    let mut clusters = Vec::new();
    let mut at = 0;
    let mut source_at = 0;
    while at < infos.len() {
        let start = infos[at].cluster as usize;
        let end = (at + 1..infos.len())
            .find(|&i| infos[i].cluster != infos[at].cluster)
            .unwrap_or(infos.len());
        let source_end = if end == infos.len() {
            line.len()
        } else {
            infos[end].cluster as usize
        };
        if start != source_at
            || source_end <= start
            || !line.is_char_boundary(source_end)
            || source_end > line.len()
        {
            return Err("Label has an unsupported visual cluster order.".into());
        }
        let text = &line[start..source_end];
        let source_chars: Vec<_> = text.chars().collect();
        let count = end - at;
        if count != 1 && count != source_chars.len() {
            return Err("Label has an unsupported multi-glyph cluster mapping.".into());
        }
        let mut glyphs = Vec::new();
        let mut advances_em = vec![0.0; source_chars.len()];
        for (index, (info, pos)) in infos[at..end].iter().zip(&positions[at..end]).enumerate() {
            if info.glyph_id == 0
                || info.glyph_id > u16::MAX as u32
                || pos.y_advance != 0
                || pos.x_offset != 0
                || pos.y_offset != 0
                || pos.x_advance < 0
                || ![0, units / 2, units].contains(&pos.x_advance)
                || face
                    .glyph_hor_advance(GlyphId(info.glyph_id as u16))
                    .map(i32::from)
                    != Some(pos.x_advance)
            {
                return Err(format!(
                    "Local label font cannot render cluster {text:?} with fixed-cell advances."
                ));
            }
            let unicode = if count == 1 {
                text.to_owned()
            } else {
                source_chars[index].to_string()
            };
            advances_em[index] = f64::from(pos.x_advance) / f64::from(units);
            glyphs.push(ShapedGlyph {
                id: info.glyph_id as u16,
                unicode,
            });
        }
        if advances_em.iter().sum::<f64>() <= 0.0 {
            return Err(format!(
                "Local label font cannot render isolated zero-width cluster {text:?}."
            ));
        }
        clusters.push(ShapedCluster {
            text: text.to_owned(),
            glyphs,
            advances_em,
        });
        source_at = source_end;
        at = end;
    }
    if source_at != line.len() {
        return Err("Label font did not cover all source text.".into());
    }
    Ok(clusters)
}
fn suitable(face: &Face<'_>) -> bool {
    let ascii = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    if !shape_line(face, ascii)
        .is_ok_and(|c| c.len() == ascii.len() && c.iter().all(|x| x.advances_em == [0.5]))
    {
        return false;
    }
    let probe = "iMW09ｱあア漢Ａ・";
    shape_line(face, probe).is_ok_and(|c| {
        c.len() == 11
            && c.iter()
                .enumerate()
                .all(|(i, x)| x.advances_em == [if i < 6 { 0.5 } else { 1.0 }])
    })
}
/// A local drag changes only a nonempty decimal run. Certify that its
/// ASCII digits and dot are independent fixed half cells, with no applicable
/// positioning/contextual lookup that could change adjacent static clusters.
/// Unknown or complex shaping tables do not grant this composition shortcut.
fn numeric_projection_safe(face: &Face<'_>) -> bool {
    let alphabet = "0123456789.";
    let glyphs: Option<Vec<_>> = alphabet.chars().map(|c| face.glyph_index(c)).collect();
    let Some(glyphs) = glyphs else { return false };
    if !shape_line(face, alphabet).is_ok_and(|clusters| {
        clusters.len() == alphabet.len() && clusters.iter().all(|c| c.advances_em == [0.5])
    }) || [
        b"GPOS", b"kern", b"kerx", b"morx", b"mort", b"trak", b"Silf",
    ]
    .iter()
    .any(|tag| face.raw_face().table(Tag::from_bytes(tag)).is_some())
    {
        return false;
    }
    if let Some(table) = face.tables().gsub {
        // These explicitly discretionary/vertical features are not used by
        // the default horizontal Canvas text renderer or native shaper.
        let discretionary = [
            "aalt", "dlig", "expt", "frac", "fwid", "hojo", "hwid", "jp78", "jp83", "jp90", "nalt",
            "nlck", "numr", "ruby", "sups", "trad", "vert", "vkna", "vrt2", "zero",
        ];
        let mut inactive = BTreeSet::new();
        let mut active = BTreeSet::new();
        for feature in table.features {
            let set = if discretionary
                .iter()
                .any(|tag| feature.tag.to_string() == *tag)
            {
                &mut inactive
            } else {
                &mut active
            };
            set.extend(feature.lookup_indices);
        }
        // Even normally optional tags can be required by a language system.
        for script in table.scripts {
            for lang in script.default_language.into_iter().chain(script.languages) {
                if let Some(index) = lang.required_feature {
                    let Some(feature) = table.features.get(index) else {
                        return false;
                    };
                    active.extend(feature.lookup_indices);
                }
            }
        }
        for index in 0..table.lookups.len() {
            if inactive.contains(&index) && !active.contains(&index) {
                continue;
            }
            let Some(lookup) = table.lookups.get(index) else {
                return false;
            };
            if lookup.flags.0 != 0 {
                return false;
            }
            for index in 0..lookup.subtables.len() {
                let Some(subtable) = lookup.subtables.get::<SubstitutionSubtable>(index) else {
                    return false;
                };
                if glyphs.iter().any(|g| subtable.coverage().contains(*g)) {
                    return false;
                }
                match subtable {
                    SubstitutionSubtable::Single(_) | SubstitutionSubtable::Alternate(_) => {}
                    SubstitutionSubtable::Ligature(ligature) => {
                        if ligature.ligature_sets.into_iter().any(|set| {
                            set.into_iter()
                                .any(|lig| lig.components.into_iter().any(|g| glyphs.contains(&g)))
                        }) {
                            return false;
                        }
                    }
                    _ => return false,
                }
            }
        }
    } else if face.raw_face().table(Tag::from_bytes(b"GSUB")).is_some() {
        return false;
    }
    // Independent single-character native receipts (not just the aggregate).
    alphabet.chars().all(|c| {
        shape_line(face, &c.to_string())
            .is_ok_and(|clusters| clusters.len() == 1 && clusters[0].advances_em == [0.5])
    })
}

fn family_key(name: &str) -> String {
    use unicode_normalization::UnicodeNormalization;
    // Conservative compatibility/case normalization of family aliases. In
    // particular a case-insensitive SVG lookup must not choose another face.
    name.nfkc()
        .flat_map(char::to_lowercase)
        .collect::<String>()
        .replace('ß', "ss")
}
fn identity_unambiguous(
    database: &Database,
    chosen: &fontdb::FaceInfo,
    identity: &LabelFontIdentity,
) -> bool {
    let family = family_key(&identity.family);
    !database
        .faces()
        .filter(|other| other.id != chosen.id)
        .any(|other| {
            let same_ps = other.post_script_name == chosen.post_script_name;
            if !same_ps && other.style != Style::Normal {
                return false;
            }
            let catalog_family = other
                .families
                .iter()
                .any(|(name, _)| family_key(name) == family);
            database
                .with_face_data(other.id, |bytes, index| {
                    // fontdb exposes its preferred typographic family OR legacy
                    // family. CSS/OS readers may also recognize the other alias.
                    let parsed = ParsedFace::parse(bytes, index).ok();
                    let matching_family = catalog_family
                        || parsed.as_ref().is_some_and(|face| {
                            face.names()
                                .into_iter()
                                .filter(|name| {
                                    matches!(
                                        name.name_id,
                                        name_id::FAMILY
                                            | name_id::TYPOGRAPHIC_FAMILY
                                            | name_id::WWS_FAMILY
                                    )
                                })
                                .filter_map(|name| name.to_string())
                                .any(|name| family_key(&name) == family)
                        });
                    let regular = other.weight == Weight::NORMAL
                        || parsed.as_ref().is_some_and(|face| {
                            face.variation_axes().into_iter().any(|axis| {
                                axis.tag == Tag::from_bytes(b"wght")
                                    && axis.min_value <= 400.0
                                    && axis.max_value >= 400.0
                            })
                        });
                    (same_ps || (matching_family && regular))
                        && fingerprint(bytes, index) != identity.fingerprint
                })
                .unwrap_or(same_ps || (catalog_family && other.weight == Weight::NORMAL))
        })
}

fn select_face() -> Result<LocalFace, String> {
    let mut database = Database::new();
    database.load_system_fonts();
    select_face_from_database(&database)
}
fn select_face_from_database(database: &Database) -> Result<LocalFace, String> {
    let mut choices: Vec<_> = database
        .faces()
        .filter(|f| {
            f.style == Style::Normal
                && f.weight == Weight::NORMAL
                && f.stretch == Stretch::Normal
                && !f.post_script_name.is_empty()
        })
        .collect();
    // Prefer a confirmed Japanese sans face when present; other installed
    // positively licensed faces qualify by actual coverage and advance.
    choices.sort_by_key(|f| {
        let family = f.families.first().map(|n| n.0.as_str()).unwrap_or("");
        (
            usize::from(family != "BIZ UDGothic"),
            family.to_owned(),
            f.post_script_name.clone(),
            f.index,
        )
    });
    for f in choices {
        let Source::File(path) = &f.source else {
            continue;
        };
        let Some(family) = f.families.first().map(|(name, _)| name.clone()) else {
            continue;
        };
        // Safe CSS/PDF identity tokens; neither source text nor a path is a font name.
        if family.is_empty()
            || family
                .chars()
                .any(|c| c.is_control() || matches!(c, '"' | '\\' | '\''))
            || !f
                .post_script_name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        {
            continue;
        }
        if fs::metadata(path).map_or(true, |m| m.len() > 64 * 1024 * 1024) {
            continue;
        }
        let Ok(data) = fs::read(path) else { continue };
        let Ok(parsed) = ParsedFace::parse(&data, f.index) else {
            continue;
        };
        if !licensed(&parsed) {
            continue;
        }
        let Some(face) = Face::from_slice(&data, f.index) else {
            continue;
        };
        if !suitable(&face) {
            continue;
        }
        let index = f.index;
        let identity = LabelFontIdentity {
            family,
            post_script_name: f.post_script_name.clone(),
            fingerprint: fingerprint(&data, index),
        };
        // Both CSS local(PostScriptName) and editable standalone SVG family
        // selection must identify the same regular face. Same-name byte
        // duplicates are harmless; a different regular face is not.
        if !identity_unambiguous(database, f, &identity) {
            continue;
        }
        let modified = fs::metadata(path).ok().and_then(|m| m.modified().ok());
        let numeric_projection_safe = numeric_projection_safe(&face);
        return Ok(LocalFace {
            identity,
            path: path.clone(),
            index,
            data,
            modified,
            numeric_projection_safe,
        });
    }
    Err("No installed, licensed Japanese fixed-cell label font is available. Labels cannot be rendered consistently.".into())
}
static LOCAL_FACE: OnceLock<Result<LocalFace, String>> = OnceLock::new();
pub(crate) fn local_face() -> Result<&'static LocalFace, String> {
    let face = LOCAL_FACE
        .get_or_init(select_face)
        .as_ref()
        .map_err(Clone::clone)?;
    let meta = fs::metadata(&face.path)
        .map_err(|_| "The selected local label font is no longer available.".to_owned())?;
    if meta.len() != face.data.len() as u64 || meta.modified().ok() != face.modified {
        return Err(
            "The selected local label font changed; reopen nuinuiCAD to resolve its identity."
                .into(),
        );
    }
    Ok(face)
}
pub(crate) fn current_face_for(identity: &LabelFontIdentity) -> Result<&'static LocalFace, String> {
    let face = local_face()?;
    let bytes = fs::read(&face.path)
        .map_err(|_| "The selected local label font is no longer available.".to_owned())?;
    if &face.identity != identity
        || fingerprint(&bytes, face.index) != identity.fingerprint
        || select_face().map_or(true, |current| current.identity != *identity)
    {
        return Err("The selected label font no longer matches the preview.".into());
    }
    Ok(face)
}
pub fn label_presentation_for_texts(texts: impl IntoIterator<Item = String>) -> LabelPresentation {
    let texts: BTreeSet<_> = texts.into_iter().collect();
    let local = match local_face() {
        Ok(f) => f,
        Err(error) => {
            return LabelPresentation {
                face: None,
                texts: vec![],
                unsupported: texts.into_iter().collect(),
                error: Some(error),
                numeric_projection_safe: false,
            }
        }
    };
    let face = Face::from_slice(&local.data, local.index).expect("validated local face");
    let mut receipts = Vec::new();
    let mut unsupported = Vec::new();
    for text in texts {
        let shaped: Result<Vec<_>, _> = normalized(&text)
            .split('\n')
            .map(|line| shape_line(&face, line))
            .collect();
        match shaped {
            Ok(lines) => receipts.push(LabelTextReceipt {
                text,
                lines: lines
                    .into_iter()
                    .map(|clusters| {
                        clusters
                            .into_iter()
                            .map(|cluster| LabelCluster {
                                text: cluster.text,
                                advances_em: cluster.advances_em,
                            })
                            .collect()
                    })
                    .collect(),
            }),
            Err(_) => unsupported.push(text),
        }
    }
    LabelPresentation {
        face: Some(local.identity.clone()),
        texts: receipts,
        unsupported,
        error: None,
        numeric_projection_safe: local.numeric_projection_safe,
    }
}

pub(crate) type ShapedLines = Vec<Vec<ShapedCluster>>;
pub(crate) fn shape_texts(
    local: &LocalFace,
    texts: impl IntoIterator<Item = String>,
) -> Result<BTreeMap<String, ShapedLines>, String> {
    let face = Face::from_slice(&local.data, local.index).expect("validated local face");
    texts
        .into_iter()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .map(|text| {
            let lines = normalized(&text)
                .split('\n')
                .map(|line| shape_line(&face, line))
                .collect::<Result<_, _>>()?;
            Ok((text, lines))
        })
        .collect()
}

/// Reject a layout prepared for a different face or text, before any output bytes
/// are written. The source scalar advances and cluster lengths remain checkable
/// against the native shape instead of trusting a Webview-provided glyph ID.
pub(crate) fn verify_layout(
    lines: &ShapedLines,
    font_size: f64,
    widths: &[f64],
    advances: &[Vec<f64>],
    cluster_lengths: Option<&[Vec<usize>]>,
) -> Result<(), String> {
    let eq = |a: f64, b: f64| (a - b).abs() <= 1e-8 * a.abs().max(b.abs()).max(1.0);
    if lines.len() != widths.len() || lines.len() != advances.len() {
        return Err("Label layout is stale.".into());
    }
    for (i, line) in lines.iter().enumerate() {
        let expected: Vec<_> = line
            .iter()
            .flat_map(|c| c.advances_em.iter().map(|a| a * font_size))
            .collect();
        if expected.len() != advances[i].len()
            || !expected.iter().zip(&advances[i]).all(|(a, b)| eq(*a, *b))
            || !eq(expected.iter().sum(), widths[i])
            || cluster_lengths.is_some_and(|v| {
                v.get(i).map_or(true, |c| {
                    c.iter()
                        .copied()
                        .ne(line.iter().map(|s| s.text.chars().count()))
                })
            })
        {
            return Err(
                "Label layout does not match the selected local font and current text.".into(),
            );
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn requires_affirmative_license_and_allows_no_restricted_embedding_flags() {
        let ofl = "This Font Software is licensed under the SIL Open Font License, Version 1.1.";
        assert!(permits_subset_embedding(0, ofl));
        for mask in [0x0002, 0x0004, 0x0008, 0x0100, 0x0200] {
            assert!(!permits_subset_embedding(mask, ofl));
        }
        assert!(!permits_subset_embedding(0, ""));
        assert!(!permits_subset_embedding(
            0,
            "SIL Open Font License, Version 1.1"
        ));
        assert!(!permits_subset_embedding(
            0,
            "is licensed under the SIL Open Font License, Version 1.1; embedding prohibited."
        ));
    }
    #[test]
    fn rejects_distinct_regular_family_even_with_different_postscript_name() {
        use fontdb::{FaceInfo, Language, ID};
        use std::sync::Arc;
        let mut database = Database::new();
        let face = |family: &str, ps: &str, bytes: Vec<u8>, weight| FaceInfo {
            id: ID::dummy(),
            source: Source::Binary(Arc::new(bytes)),
            index: 0,
            families: vec![(family.into(), Language::English_UnitedStates)],
            post_script_name: ps.into(),
            style: Style::Normal,
            weight,
            stretch: Stretch::Normal,
            monospaced: true,
        };
        let original = vec![1, 2, 3];
        let id = database.push_face_info(face(
            "Example Family",
            "Example-Regular",
            original.clone(),
            Weight::NORMAL,
        ));
        let identity = LabelFontIdentity {
            family: "Example Family".into(),
            post_script_name: "Example-Regular".into(),
            fingerprint: fingerprint(&original, 0),
        };
        database.push_face_info(face(
            "Example Family",
            "Example-Bold",
            vec![2, 3, 4],
            Weight::BOLD,
        ));
        database.push_face_info(face(
            "Other Family",
            "Other-Regular",
            vec![2, 3, 4],
            Weight::NORMAL,
        ));
        database.push_face_info(face(
            "Example Family",
            "Example-Regular",
            original,
            Weight::NORMAL,
        ));
        assert!(identity_unambiguous(
            &database,
            database.face(id).unwrap(),
            &identity
        ));
        let collision = database.push_face_info(face(
            "example FAMILY",
            "Example-AnotherRegular",
            vec![4, 5, 6],
            Weight::NORMAL,
        ));
        assert!(!identity_unambiguous(
            &database,
            database.face(id).unwrap(),
            &identity
        ));
        database.remove_face(collision);
        database.push_face_info(face(
            "Other Family",
            "Example-Regular",
            vec![4, 5, 6],
            Weight::NORMAL,
        ));
        assert!(!identity_unambiguous(
            &database,
            database.face(id).unwrap(),
            &identity
        ));
    }
    #[cfg(unix)]
    #[test]
    fn actual_local_face_selection_rejects_ambiguous_catalog_but_allows_identical_file_alias() {
        let local = match local_face() {
            Ok(local) => local,
            Err(error) => {
                assert_ne!(
                    std::env::var("NUINUICAD_REQUIRE_LOCAL_LABEL_FONT").as_deref(),
                    Ok("1"),
                    "{error}"
                );
                return;
            }
        };
        let directory =
            std::env::temp_dir().join(format!("nui-font-catalog-test-{}", std::process::id()));
        fs::create_dir(&directory).unwrap();
        let alias = directory.join("identical.ttc");
        // Only a disposable catalog alias, not an installed or copied font.
        std::os::unix::fs::symlink(&local.path, &alias).unwrap();
        let mut database = Database::new();
        database.load_font_file(&local.path).unwrap();
        database.load_font_file(&alias).unwrap();
        assert_eq!(
            select_face_from_database(&database).unwrap().identity,
            local.identity
        );
        let mut conflict = database
            .faces()
            .find(|f| {
                f.index == local.index && f.post_script_name == local.identity.post_script_name
            })
            .unwrap()
            .clone();
        // Distinct PostScript face in the same regular family. On the Mac
        // fixture the TTC already has another actual distinct face; use that
        // byte identity, but model its regular match in this test catalog.
        if let Some(other) = database.faces().find(|f| f.index != local.index) {
            conflict.index = other.index;
            conflict.post_script_name = other.post_script_name.clone();
        } else {
            conflict.source = Source::Binary(std::sync::Arc::new(vec![1, 2, 3]));
            conflict.post_script_name = "Other-Regular".into();
        }
        assert_ne!(conflict.post_script_name, local.identity.post_script_name);
        database.push_face_info(conflict);
        assert!(select_face_from_database(&database).is_err());
        fs::remove_dir_all(directory).unwrap();
    }
    #[test]
    fn rejects_forged_layout_receipt_even_with_valid_aggregate_width() {
        let lines = vec![vec![ShapedCluster {
            text: "ｶﾞ".into(),
            glyphs: vec![],
            advances_em: vec![0.5, 0.5],
        }]];
        assert!(verify_layout(&lines, 4.0, &[4.0], &[vec![2.0, 2.0]], Some(&[vec![2]])).is_ok());
        assert!(verify_layout(&lines, 4.0, &[4.0], &[vec![4.0, 0.0]], Some(&[vec![2]])).is_err());
        assert!(
            verify_layout(&lines, 4.0, &[4.0], &[vec![2.0, 2.0]], Some(&[vec![1, 1]])).is_err()
        );
    }
}
