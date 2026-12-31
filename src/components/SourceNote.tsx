import { openReviewUrl, removalUrl } from "../lib/forum";

const LICENSE = "https://creativecommons.org/licenses/by/4.0/";
const out = { target: "_blank", rel: "noopener noreferrer" };

export default function SourceNote({ id, short }: { id?: string; short?: boolean }) {
  if (short && id) return (
    <p className="muted replay-source">
      Texts from <a href={openReviewUrl(id)} {...out}>OpenReview</a>, <a href={LICENSE} {...out}>CC BY 4.0</a>. We hid names and contacts, cut the passages that reveal
      the decision, shown as [...], and marked the arguments. <a href={removalUrl(id)} {...out}>Request a removal</a>
    </p>
  );
  return (
    <p className="muted source-note">
      {id ? <>The texts of this discussion were written by its participants on <a href={openReviewUrl(id)} {...out}>OpenReview</a>, under </>
        : <>Reviews, meta-reviews and comments were written by their authors on OpenReview, linked from every paper, under </>}
      <a href={LICENSE} {...out}>CC BY 4.0</a>. We changed them only by hiding names, email addresses and personal accounts, deleting the passages of
      {id ? " the meta-review that reveal" : " meta-reviews that reveal"} the decision, shown as [...], and marking the arguments. Although the license allows this reuse,
      you can request the immediate removal of {id ? "this" : "any"} discussion, or of a single thread, by <a href={removalUrl(id)} {...out}>opening an issue</a> on
      our repository, without giving a reason or saying who you are. Our email addresses will be added here once the paper presenting the tool, now under
      anonymous review, is accepted.
    </p>
  );
}
