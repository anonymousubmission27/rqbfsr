import { openReviewUrl } from "../lib/forum";

const LICENSE = "https://creativecommons.org/licenses/by/4.0/";
const out = { target: "_blank", rel: "noopener noreferrer" };

/** Source, license and changes of the texts (the attribution asked by CC BY), and how to have them removed.
 *  With a paper it is about its discussion, without it is about the whole site.
 *  The addresses of the authors go here once the paper is accepted. */
export default function SourceNote({ id }: { id?: string }) {
  return (
    <p className="muted source-note">
      {id ? <>The texts of this discussion were written by its participants on <a href={openReviewUrl(id)} {...out}>OpenReview</a>, under </>
        : <>Reviews, meta-reviews and comments were written by their authors on OpenReview, linked from every paper, under </>}
      <a href={LICENSE} {...out}>CC BY 4.0</a>. We changed them only by hiding names, email addresses and personal accounts, deleting the passages of
      {id ? " the meta-review that reveal" : " meta-reviews that reveal"} the decision, and marking the arguments. Although the license allows this reuse,
      you can request the immediate removal of {id ? "this" : "any"} discussion, or of a single thread, by email to the authors of this tool, without giving a
      reason. Their addresses will be listed here once the paper presenting the tool, now under anonymous review, is accepted.
    </p>
  );
}
