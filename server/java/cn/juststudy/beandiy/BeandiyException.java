package cn.juststudy.beandiy;

/** 业务异常：携带 HTTP 状态码，由 Controller 统一转成 { "error": "..." }。 */
public class BeandiyException extends RuntimeException {

    private final int status;

    public BeandiyException(int status, String message) {
        super(message);
        this.status = status;
    }

    public int getStatus() {
        return status;
    }
}
