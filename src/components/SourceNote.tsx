import { openReviewUrl, removalUrl } from "../lib/forum";

const LICENSE = "https://creativecommons.org/licenses/by/4.0/";
const out = { target: "_blank", rel: "noopener noreferrer" };

/** Source, license and changes of the texts (the attribution asked by CC BY), and how to have them removed.
 *  With a paper it is about its discussion, without it is about the whole site. */
export default function SourceNote({ id }: { id?: string }) {
  return (
    <p className="muted source-note">
      {id ? <>The texts of this discussion were written by its participants on <a href={openReviewUrl(id)} {...out}>OpenReview</a>, under </>
        : <>Reviews, meta-reviews and comments were written by their authors on OpenReview, linked from every paper, under </>}
      <a href={LICENSE} {...out}>CC BY 4.0</a>. We changed them only by hiding names, email addresses and personal accounts, deleting the passages of
      {id ? " the meta-review that reveal" : " meta-reviews that reveal"} the decision, and marking the arguments.{" "}
      {id ? <>Although the license allows this reuse, you can <a href={removalUrl(id)} {...out}>request the immediate removal</a> of this discussion, or of a single thread, without giving a reason.</>
        : <>Although the license allows this reuse, you can <a href={removalUrl()} {...out}>request the immediate removal</a> of any discussion, or of a single thread, without giving a reason.</>}
    </p>
  );
}
