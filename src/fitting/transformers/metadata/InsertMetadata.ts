import { setMetadata, type MetadataChildRecord, type MetadataRecord } from 'espressivo';
import { Mpm, unwrap } from '../../instructions/index';
import { Alignment } from '../../alignment';
import { AbstractTransformer, type TransformationOptions } from '../Transformer';

export interface AuthorOptions {
  number: number;
  text: string;
}

export interface CommentOptions {
  text: string;
}

export interface RelatedResourceOptions {
  uri: string;
  type: string;
}

export interface InsertMetadataOptions extends TransformationOptions {
  authors?: AuthorOptions[];
  comments?: CommentOptions[];
  relatedResources?: RelatedResourceOptions[];
}

/**
 * The `<metadata>` the options describe, or null where they describe nothing.
 *
 * In meico's order: each author followed by the comment of its index, and the related resources,
 * where there are any, after the first of those pairs.
 */
const metadataOf = ({
  authors = [],
  comments = [],
  relatedResources = [],
}: InsertMetadataOptions): MetadataRecord | null => {
  if (authors.length === 0 && comments.length === 0 && relatedResources.length === 0) return null;

  const children: MetadataChildRecord[] = [];
  const pairs = Math.max(authors.length, comments.length, 1);
  for (let index = 0; index < pairs; ++index) {
    const author = authors.at(index);
    if (author) {
      children.push({ kind: 'author', ref: null, name: author.text, number: author.number, id: null });
    }
    const comment = comments.at(index);
    if (comment) children.push({ kind: 'comment', ref: null, text: comment.text, id: null });
    if (index === 0 && relatedResources.length > 0) {
      children.push({
        kind: 'relatedResources',
        ref: null,
        resources: relatedResources.map(({ uri, type }) => ({
          kind: 'resource',
          ref: null,
          uri,
          type,
          id: null,
        })),
      });
    }
  }
  return { kind: 'metadata', ref: null, children };
};

/**
 * Writes the document's `<metadata>`: who made this performance description, what they said
 * about it, and which files it relates to.
 *
 * The one transformer that touches nothing dated — it adds no instruction and reads no note, so
 * it can stand anywhere in a chain.
 */
export class InsertMetadata extends AbstractTransformer<InsertMetadataOptions> {
  readonly name = 'InsertMetadata';
  requires = [];

  constructor(options?: InsertMetadataOptions) {
    super(options || {});
  }

  range(): undefined {
    return undefined;
  }

  protected transform(_msm: Alignment, mpm: Mpm): void {
    const metadata = metadataOf(this.options);
    if (metadata === null) return;

    // Replaced, not added to: what the options say is the whole of the metadata, so a chain run
    // twice over the same document lists every author once. A new `<metadata>` is written first
    // in `<mpm>`, where MPM's content model, `metadata? performance+`, wants it.
    mpm.record = unwrap(setMetadata(mpm.record, metadata));
  }
}
